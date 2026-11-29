import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Zap, Pause, Play, Volume2, VolumeX, Target, BookmarkPlus, Check } from 'lucide-react';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { audioArbiter } from '../../services/audioArbiter';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout, GlobalLensContext } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  SparkPepEngine,
  EnsembleResult,
  TrendPoint,
  PepBaseline,
  EPOCH_PRE_MS,
  EPOCH_POST_MS,
  EPOCH_LEN,
  GRID_MS,
  loadPepBaseline,
  savePepBaseline,
  rollingMedian,
  trendSlopePerMin,
  computeBaseline
} from './spark/sparkPepEngine';

import type { DiagnosticsMetrics } from '../../types';

interface SparkThudModuleProps {
  id: string;
  index: number;
  /** Legacy worker estimate (BLE-clock referenced); used only as a fallback when raw ECG is absent. */
  pepLatency: number; // ms
  diagnostics?: DiagnosticsMetrics;
  ecgBuffer: React.MutableRefObject<{ i: number; v: number }[]>;
  accBuffer: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
  bpm?: number;
  rmssd?: number;
  coherenceScore?: number;
  syntropyIndex?: number;
  breathCadenceBpm?: number;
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

type ViewMode = 'ENSEMBLE' | 'LIVE';
type EnsembleN = 8 | 12 | 16;

const safe = (n: number | undefined, fb = 0) => (typeof n === 'number' && Number.isFinite(n) ? n : fb);
const CALIBRATION_MS = 60000;
const STALE_MS = 5000;
const AMBER = '#fbbf24';
const SKY = '#38bdf8';
const TEAL = '#2dd4bf';
const SLATE = '#94a3b8';

interface FrozenSnapshot {
  ensemble: EnsembleResult | null;
  trend: TrendPoint[];
  now: number;
  ecg: { i: number; v: number }[];
  acc: { t: number; x: number; y: number; z: number }[];
}

export const SparkThudModule: React.FC<SparkThudModuleProps> = ({
  id,
  index,
  pepLatency,
  diagnostics,
  ecgBuffer,
  accBuffer,
  bpm,
  rmssd,
  coherenceScore,
  syntropyIndex,
  breathCadenceBpm,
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
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';

  const [view, setView] = useState<ViewMode>('ENSEMBLE');
  const [ensembleN, setEnsembleN] = useState<EnsembleN>(12);
  const [frozen, setFrozen] = useState<FrozenSnapshot | null>(null);
  const [ensemble, setEnsemble] = useState<EnsembleResult | null>(null);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [baseline, setBaseline] = useState<PepBaseline | null>(() => loadPepBaseline());
  const [calibStart, setCalibStart] = useState<number | null>(null);
  const [calibNow, setCalibNow] = useState(0);
  const [beatCue, setBeatCue] = useState(false);
  const [logged, setLogged] = useState(false);

  const engineRef = useRef<SparkPepEngine | null>(null);
  if (!engineRef.current) engineRef.current = new SparkPepEngine();
  const calibValuesRef = useRef<number[]>([]);
  const calibStartRef = useRef<number | null>(null);
  calibStartRef.current = calibStart;
  const beatCueRef = useRef(beatCue);
  beatCueRef.current = beatCue;

  // ---- Engine wiring ----
  useEffect(() => {
    engineRef.current!.ensembleSize = ensembleN;
    engineRef.current!.recompute();
    if (engineRef.current!.latest) setEnsemble(engineRef.current!.latest);
  }, [ensembleN]);

  useEffect(() => {
    const engine = engineRef.current!;
    engine.onBeat = (r) => {
      setEnsemble(r);
      setTrend([...engine.getTrend()]);
      if (calibStartRef.current !== null && r.pepMs !== null && r.quality >= 50) {
        calibValuesRef.current.push(r.pepMs);
      }
      if (calibStartRef.current !== null) setCalibNow(Date.now());
      if (beatCueRef.current && r.pepMs !== null) {
        const d = Math.max(40, Math.min(220, Math.round(r.pepMs)));
        sensoryCueEngine.playScheduledTone(0, 880, 16, -0.2);
        sensoryCueEngine.playScheduledTone(d, 118, 80, 0.2);
      }
    };
    return () => {
      engine.onBeat = null;
    };
  }, []);

  const active = isPowered && !isMinimized && !frozen;
  const [ecgFlowing, setEcgFlowing] = useState(false);
  const [, setStaleTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const check = () => {
      const buf = ecgBuffer.current || [];
      const last = buf.length ? buf[buf.length - 1].i : 0;
      setEcgFlowing(last > 0 && Date.now() - last < 3000);
      setStaleTick(t => t + 1);
    };
    check();
    const h = window.setInterval(check, 2000);
    return () => window.clearInterval(h);
  }, [active, ecgBuffer]);
  useEffect(() => {
    if (!active) return;
    const tick = () => {
      engineRef.current!.ingest(ecgBuffer.current || [], accBuffer.current || []);
    };
    tick();
    const h = window.setInterval(tick, 100);
    return () => window.clearInterval(h);
  }, [active, ecgBuffer, accBuffer]);

  // Finish calibration
  useEffect(() => {
    if (calibStart === null) return;
    const h = window.setTimeout(() => {
      const b = computeBaseline(calibValuesRef.current);
      if (b) {
        setBaseline(b);
        savePepBaseline(b);
      }
      setCalibStart(null);
    }, CALIBRATION_MS);
    return () => window.clearTimeout(h);
  }, [calibStart]);

  // ---- Audio arbiter registration for the opt-in beat cue ----
  useEffect(() => {
    const unregister = audioArbiter.register('spark-beat-cue', 'SYNTH', () => setBeatCue(false));
    return () => {
      audioArbiter.release('spark-beat-cue');
      unregister();
    };
  }, []);
  useEffect(() => {
    if (beatCue) audioArbiter.claim('spark-beat-cue');
    else audioArbiter.release('spark-beat-cue');
  }, [beatCue]);
  useEffect(() => {
    if (!isPowered || isMinimized) setBeatCue(false);
  }, [isPowered, isMinimized]);

  // ---- Derived measurement ----
  const shownEnsemble = frozen ? frozen.ensemble : ensemble;
  const shownTrend = frozen ? frozen.trend : trend;
  const isFresh = !!shownEnsemble && (frozen ? true : Date.now() - shownEnsemble.updatedAt < STALE_MS);
  const measuredPep = isFresh && shownEnsemble?.pepMs != null && shownEnsemble.quality >= 35 ? shownEnsemble.pepMs : null;
  const fallbackPep = safe(pepLatency) > 0 ? safe(pepLatency) : null;
  const source: 'ENSEMBLE' | 'ESTIMATE' | 'NONE' =
    measuredPep !== null ? 'ENSEMBLE' : fallbackPep !== null && !isFresh && !ecgFlowing ? 'ESTIMATE' : 'NONE';
  const pep = source === 'ENSEMBLE' ? measuredPep! : source === 'ESTIMATE' ? fallbackPep! : 0;
  const rAo = isFresh ? shownEnsemble?.rAoMs ?? null : null;
  const quality = isFresh ? shownEnsemble?.quality ?? 0 : 0;
  const beatsUsed = isFresh ? shownEnsemble?.beats ?? 0 : 0;
  const meanRr = isFresh ? shownEnsemble?.meanRrMs ?? 0 : 0;
  const pepRrPct = source === 'ENSEMBLE' && meanRr > 0 ? (pep / meanRr) * 100 : null;
  const hasReading = source !== 'NONE';

  const zScore = baseline && source === 'ENSEMBLE' ? (pep - baseline.mean) / baseline.sd : null;

  const drive = useMemo(() => {
    if (!hasReading) return { key: 'none', color: SLATE };
    if (zScore !== null) {
      if (zScore <= -1.5) return { key: 'up', color: AMBER };
      if (zScore >= 1.5) return { key: 'deep', color: SKY };
      return { key: 'rest', color: TEAL };
    }
    if (pep < 80) return { key: 'up', color: AMBER };
    if (pep > 120) return { key: 'deep', color: SKY };
    return { key: 'rest', color: TEAL };
  }, [hasReading, zScore, pep]);

  const driveLabel = (() => {
    if (!hasReading) return isIntuitive ? 'Listening for beats' : 'Acquiring';
    const rel = zScore !== null;
    if (isIntuitive) {
      return drive.key === 'up' ? 'Revved up' : drive.key === 'deep' ? 'Calm and unhurried' : 'Steady';
    }
    if (isFrontier) {
      return drive.key === 'up' ? 'Fast transduction' : drive.key === 'deep' ? 'Slow, relaxed transduction' : 'Balanced transduction';
    }
    if (rel) return drive.key === 'up' ? 'Sympathetic up-shift' : drive.key === 'deep' ? 'Longer than your rest' : 'Near your rest';
    return drive.key === 'up' ? 'Short PEP (high drive)' : drive.key === 'deep' ? 'Long PEP (low drive)' : 'Typical resting range';
  })();

  const smoothed = useMemo(() => rollingMedian(shownTrend, 5), [shownTrend]);
  const slope = useMemo(() => {
    const cut = (frozen ? frozen.now : Date.now()) - 120000;
    return trendSlopePerMin(smoothed.filter(p => p.t >= cut));
  }, [smoothed, frozen]);

  const qualityHint =
    source === 'ENSEMBLE' && quality < 55
      ? 'Signal is noisy. Sit still, breathe softly, and check the strap is snug.'
      : null;

  // ---- Refs for draw callbacks ----
  const liveRef = useRef({ ensemble: shownEnsemble, smoothed, baseline, frozen, isDarkMode, isIntuitive });
  liveRef.current = { ensemble: shownEnsemble, smoothed, baseline, frozen, isDarkMode, isIntuitive };
  const scopeGainRef = useRef({ ecg: 1, scg: 0.05, at: 0 });

  // ---- Ensemble (beat-locked) view ----
  const drawEnsemble = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const { ensemble: ens, isDarkMode: dark, isIntuitive: intuitive } = liveRef.current;
    ctx.clearRect(0, 0, width, height);
    const padL = 8, padR = 8, padB = 16;
    const plotW = width - padL - padR;
    const spanMs = EPOCH_PRE_MS + EPOCH_POST_MS;
    const xOf = (ms: number) => padL + ((ms + EPOCH_PRE_MS) / spanMs) * plotW;
    const ecgMid = (height - padB) * 0.3;
    const scgMid = (height - padB) * 0.74;
    const chH = (height - padB) * 0.2;
    const grid = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
    const text = dark ? '#64748b' : '#94a3b8';

    // time grid every 100 ms
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    for (let ms = -100; ms <= EPOCH_POST_MS; ms += 100) {
      const x = xOf(ms);
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 4);
      ctx.lineTo(x, height - padB);
      ctx.stroke();
      ctx.fillStyle = text;
      ctx.fillText(ms === 0 ? (intuitive ? 'beat' : 'R') : `${ms > 0 ? '+' : ''}${ms}`, x, height - 4);
    }
    ctx.textAlign = 'left';

    if (!ens || ens.beats < 3) {
      ctx.fillStyle = text;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        intuitive ? 'Gathering a few calm heartbeats...' : `Building beat-locked ensemble · ${ens?.beats ?? 0}/3 beats`,
        width / 2,
        (height - padB) / 2
      );
      ctx.textAlign = 'left';
      return;
    }

    const xIdx = (i: number) => xOf(i * GRID_MS - EPOCH_PRE_MS);

    // PEP band (Q-onset → AO)
    if (ens.qOnsetMs !== null && ens.aoMs !== null) {
      const x1 = xOf(ens.qOnsetMs);
      const x2 = xOf(ens.aoMs);
      const g = ctx.createLinearGradient(x1, 0, x2, 0);
      g.addColorStop(0, 'rgba(251,191,36,0.14)');
      g.addColorStop(1, 'rgba(56,189,248,0.14)');
      ctx.fillStyle = g;
      ctx.fillRect(x1, 4, x2 - x1, height - padB - 4);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(251,191,36,0.7)';
      ctx.beginPath(); ctx.moveTo(x1, 4); ctx.lineTo(x1, height - padB); ctx.stroke();
      ctx.strokeStyle = 'rgba(56,189,248,0.7)';
      ctx.beginPath(); ctx.moveTo(x2, 4); ctx.lineTo(x2, height - padB); ctx.stroke();
      ctx.restore();
      ctx.font = '10px monospace';
      ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      const label = `${intuitive ? 'Gap' : 'PEP'} ${Math.round(ens.aoMs - ens.qOnsetMs)} ms`;
      const lw = ctx.measureText(label).width;
      ctx.fillText(label, Math.min(width - lw - 6, Math.max(6, (x1 + x2) / 2 - lw / 2)), 14);
    }

    // ECG ensemble
    let maxE = 1e-6;
    for (let i = 0; i < EPOCH_LEN; i++) maxE = Math.max(maxE, Math.abs(ens.ecg[i]));
    ctx.beginPath();
    for (let i = 0; i < EPOCH_LEN; i++) {
      const x = xIdx(i), y = ecgMid - (ens.ecg[i] / maxE) * chH;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // SCG: faint individual beats, then ensemble
    let maxS = 1e-6;
    for (let i = 0; i < EPOCH_LEN; i++) maxS = Math.max(maxS, Math.abs(ens.scg[i]));
    maxS *= 1.15;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, scgMid - chH * 1.4, width, chH * 2.8);
    ctx.clip();
    ctx.lineWidth = 1;
    ctx.strokeStyle = dark ? 'rgba(56,189,248,0.13)' : 'rgba(2,132,199,0.15)';
    for (const b of ens.recentScg) {
      ctx.beginPath();
      for (let i = 0; i < EPOCH_LEN; i++) {
        const x = xIdx(i), y = scgMid - (b[i] / maxS) * chH;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    for (let i = 0; i < EPOCH_LEN; i++) {
      const x = xIdx(i), y = scgMid - (ens.scg[i] / maxS) * chH;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = SKY;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // markers
    const dot = (ms: number, y: number, c: string) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(xOf(ms), y, 3, 0, Math.PI * 2);
      ctx.fill();
    };
    if (ens.qOnsetMs !== null) {
      const qi = Math.round((ens.qOnsetMs + EPOCH_PRE_MS) / GRID_MS);
      dot(ens.qOnsetMs, ecgMid - (ens.ecg[qi] / maxE) * chH, AMBER);
    }
    if (ens.aoMs !== null) {
      const ai = Math.round((ens.aoMs + EPOCH_PRE_MS) / GRID_MS);
      dot(ens.aoMs, scgMid - (ens.scg[ai] / maxS) * chH, SKY);
    }

    ctx.font = '10px monospace';
    ctx.fillStyle = AMBER;
    ctx.fillText(intuitive ? 'SPARK · electrical' : `ECG · ${ens.beats}-beat average${ens.qOnsetMs !== null ? ' · Q' : ''}`, padL + 2, ecgMid - chH - 4 > 20 ? ecgMid - chH - 4 : 26);
    ctx.fillStyle = SKY;
    ctx.fillText(intuitive ? 'THUD · valve opening' : `SCG Z · ${ens.beats}-beat average · AO`, padL + 2, scgMid - chH * 1.15);
  }, []);

  // ---- Live wipe scope (opt-in, fixed scaling) ----
  const drawLive = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const { frozen: snap, isDarkMode: dark, isIntuitive: intuitive } = liveRef.current;
    ctx.clearRect(0, 0, width, height);
    const sweepMs = 4000;
    const now = snap ? snap.now : Date.now();
    const midY = height / 2;
    const ecgMid = height * 0.27;
    const scgMid = height * 0.74;
    const text = dark ? '#64748b' : '#94a3b8';

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, midY); ctx.lineTo(width, midY); ctx.stroke();

    const ecgRaw = snap ? snap.ecg : ecgBuffer.current || [];
    const accRaw = snap ? snap.acc : accBuffer.current || [];
    const start = now - sweepMs;

    // Gain updates at most once per second (no per-frame rescaling)
    const g = scopeGainRef.current;
    if (now - g.at > 1000) {
      let me = 0.3;
      for (const p of ecgRaw) if (p.i >= start) me = Math.max(me, Math.abs(p.v));
      let mean = 0, cnt = 0;
      for (const p of accRaw) if (p.t >= start) { mean += p.z; cnt++; }
      mean = cnt ? mean / cnt : 0;
      let ms = 0.02;
      const unit = Math.abs(mean) > 20 ? 1 / 1000 : 1;
      for (const p of accRaw) if (p.t >= start) ms = Math.max(ms, Math.abs((p.z - mean) * unit));
      g.ecg = g.ecg * 0.6 + me * 0.4;
      g.scg = g.scg * 0.6 + ms * 0.4;
      g.at = now;
    }

    const cursorX = ((now % sweepMs) / sweepMs) * width;
    const xOfT = (t: number) => ((t % sweepMs) / sweepMs) * width;

    const drawWipe = (pts: { t: number; y: number }[], color: string) => {
      ctx.beginPath();
      let prevX = -1;
      for (const p of pts) {
        const x = xOfT(p.t);
        if (prevX < 0 || x < prevX) ctx.moveTo(x, p.y); else ctx.lineTo(x, p.y);
        prevX = x;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    };

    const ecgPts: { t: number; y: number }[] = [];
    for (const p of ecgRaw) if (p.i >= start && p.i <= now) ecgPts.push({ t: p.i, y: ecgMid - (p.v / g.ecg) * height * 0.2 });
    if (ecgPts.length >= 2) drawWipe(ecgPts, AMBER);
    else {
      ctx.fillStyle = text; ctx.font = '10px monospace'; ctx.textAlign = 'center';
      ctx.fillText(intuitive ? 'Waiting for the electrical signal...' : 'Awaiting ECG...', width / 2, ecgMid + 4); ctx.textAlign = 'left';
    }

    let mean = 0, cnt = 0;
    for (const p of accRaw) if (p.t >= start) { mean += p.z; cnt++; }
    mean = cnt ? mean / cnt : 0;
    const unit = Math.abs(mean) > 20 ? 1 / 1000 : 1;
    const accPts: { t: number; y: number }[] = [];
    for (const p of accRaw) if (p.t >= start && p.t <= now) accPts.push({ t: p.t, y: scgMid - (((p.z - mean) * unit) / g.scg) * height * 0.19 });
    if (accPts.length >= 2) drawWipe(accPts, SKY);
    else {
      ctx.fillStyle = text; ctx.font = '10px monospace'; ctx.textAlign = 'center';
      ctx.fillText(intuitive ? 'Waiting for the chest motion signal...' : 'Awaiting chest accelerometer...', width / 2, scgMid + 4); ctx.textAlign = 'left';
    }

    // erase bar just ahead of the cursor
    ctx.fillStyle = dark ? '#070a11' : '#f8fafc';
    ctx.fillRect(cursorX + 1, 0, Math.min(14, width - cursorX), height);

    ctx.font = '10px monospace';
    ctx.fillStyle = AMBER;
    ctx.fillText(intuitive ? `Spark · electrical signal${snap ? ' · paused' : ''}` : `CH1 · ECG (mV) · 4.0s${snap ? ' · FROZEN' : ''}`, 10, 14);
    ctx.fillStyle = SKY;
    ctx.fillText(intuitive ? 'Thud · chest motion' : 'CH2 · SCG Z (g)', 10, midY + 14);
  }, [ecgBuffer, accBuffer]);

  // ---- Trend sparkline ----
  const drawTrend = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const { smoothed: pts, baseline: base, frozen: snap, isDarkMode: dark, isIntuitive: intuitive } = liveRef.current;
    ctx.clearRect(0, 0, width, height);
    const text = dark ? '#64748b' : '#94a3b8';
    const now = snap ? snap.now : Date.now();
    const spanMs = 5 * 60 * 1000;
    const t0 = now - spanMs;
    if (pts.length < 2) {
      ctx.fillStyle = text;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(intuitive ? 'Your trend shows up over the next minute' : 'Trend builds over the next minute', width / 2, height / 2 + 3);
      ctx.textAlign = 'left';
      return;
    }
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) { lo = Math.min(lo, p.pep); hi = Math.max(hi, p.pep); }
    if (base) { lo = Math.min(lo, base.mean - base.sd * 1.5); hi = Math.max(hi, base.mean + base.sd * 1.5); }
    if (hi - lo < 20) { const c = (hi + lo) / 2; lo = c - 10; hi = c + 10; }
    const padT = 6, padB = 6;
    const yOf = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (height - padT - padB);
    const xOf = (t: number) => ((t - t0) / spanMs) * (width - 40);

    if (base) {
      ctx.fillStyle = dark ? 'rgba(45,212,191,0.10)' : 'rgba(13,148,136,0.10)';
      const y1 = yOf(base.mean + base.sd), y2 = yOf(base.mean - base.sd);
      ctx.fillRect(0, y1, width - 40, y2 - y1);
      ctx.strokeStyle = 'rgba(45,212,191,0.45)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(0, yOf(base.mean)); ctx.lineTo(width - 40, yOf(base.mean)); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    let started = false;
    for (const p of pts) {
      if (p.t < t0) continue;
      const x = xOf(p.t), y = yOf(p.pep);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.font = '9px monospace';
    ctx.fillStyle = text;
    ctx.fillText(`${Math.round(hi)}`, width - 34, padT + 7);
    ctx.fillText(`${Math.round(lo)} ms`, width - 34, height - padB);
    ctx.fillText('5 min', 2, height - 2);
  }, []);

  // ---- Actions ----
  const handleHearSparkThud = () => {
    const delayMs = hasReading ? Math.max(40, Math.min(220, Math.round(pep))) : 95;
    sensoryCueEngine.playScheduledTone(0, 1180, 28, -0.25);
    sensoryCueEngine.playScheduledTone(delayMs, 118, 90, 0.25);
  };

  const toggleFreeze = () => {
    setFrozen(prev =>
      prev
        ? null
        : {
            ensemble,
            trend: [...trend],
            now: Date.now(),
            ecg: (ecgBuffer.current || []).slice(-650),
            acc: (accBuffer.current || []).slice(-900)
          }
    );
  };

  const startCalibration = () => {
    if (calibStart !== null) {
      setCalibStart(null);
      calibValuesRef.current = [];
      return;
    }
    calibValuesRef.current = [];
    setCalibStart(Date.now());
    setCalibNow(Date.now());
  };

  const clearBaseline = () => {
    setBaseline(null);
    savePepBaseline(null);
  };

  const logToMemory = () => {
    if (source !== 'ENSEMBLE') return;
    const parts = [
      `Spark-Thud · PEP ${Math.round(pep)} ms`,
      rAo !== null ? `R→AO ${Math.round(rAo)} ms` : null,
      pepRrPct !== null ? `PEP/RR ${pepRrPct.toFixed(1)}%` : null,
      zScore !== null ? `z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs rest` : null,
      `Q ${quality}%`,
      `${beatsUsed} beats`
    ].filter(Boolean);
    appendCoherenceSession({
      bpm: Math.round(safe(bpm, meanRr > 0 ? 60000 / meanRr : 0)),
      rmssd: Math.round(safe(rmssd)),
      coherenceScore: Math.round(safe(coherenceScore)),
      syntropyIndex: Math.round(safe(syntropyIndex)),
      breathCadenceBpm: safe(breathCadenceBpm, 6),
      captureMode: 'instant',
      note: parts.join(' · ')
    });
    setLogged(true);
    window.setTimeout(() => setLogged(false), 2500);
  };

  // ---- Copy ----
  const calibRemaining = calibStart !== null ? Math.max(0, Math.ceil((CALIBRATION_MS - (calibNow - calibStart)) / 1000)) : 0;

  const coachingCue = (() => {
    if (calibStart !== null) {
      return isIntuitive
        ? `Learning your resting rhythm. Sit still and breathe gently for about ${calibRemaining}s more.`
        : `Recording rest baseline · ${calibValuesRef.current.length} clean ensembles · ~${calibRemaining}s remaining.`;
    }
    if (!hasReading) {
      return isIntuitive
        ? 'Wear the chest strap snugly and sit still. We line up each electrical spark with the chest thump that follows it.'
        : 'Detecting R-peaks on raw ECG and averaging R-locked SCG beats to locate aortic opening.';
    }
    if (source === 'ESTIMATE') {
      return isIntuitive
        ? 'Rough estimate only. Connect a strap that streams raw ECG and motion for a real measurement.'
        : 'Raw ECG/ACC unavailable. Showing the legacy worker estimate, which is referenced to the BLE beat clock and is unreliable.';
    }
    if (qualityHint) return qualityHint;
    const r = Math.round(pep);
    if (isIntuitive) {
      if (drive.key === 'up') return `Your heart is launching blood quickly (${r} ms gap). That usually means more adrenaline. A few slow exhales can soften it.`;
      if (drive.key === 'deep') return `A long, unhurried ${r} ms gap. Your heart is pumping gently right now.`;
      return `A steady ${r} ms gap between spark and thud. Nothing is pushing your heart hard.`;
    }
    if (isFrontier) {
      return `${r} ms excitation-to-ejection transduction · ${pepRrPct !== null ? `${pepRrPct.toFixed(1)}% of the cycle` : ''}${slope !== null ? ` · drift ${slope >= 0 ? '+' : ''}${slope.toFixed(1)} ms/min` : ''}.`;
    }
    const zTxt = zScore !== null ? ` (z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs rest)` : ' (population range; calibrate for a personal baseline)';
    return `PEP ${r} ms${zTxt}. Shorter PEP tracks β-adrenergic inotropy; also shortened by higher preload and lengthened by lower preload or afterload.`;
  })();

  const headerLabel = isIntuitive ? 'Gap' : 'PEP';
  const pepDisplay = hasReading ? Math.round(pep) : '--';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Spark to Thud', empirical: 'Electromechanical Coupling (PEP)' }}
      subtitle={`${isIntuitive ? 'The gap between each heartbeat’s signal and its push' : 'ECG Q-onset → SCG aortic opening'} · ${driveLabel}${source === 'ESTIMATE' ? (isIntuitive ? ' · Rough guess' : ' · Estimate') : ''}${frozen ? (isIntuitive ? ' · Paused' : ' · Frozen') : ''}`}
      icon={<Zap className="w-4 h-4 text-amber-400" />}
      headerContent={
        <HeaderStatusReadout label={headerLabel} value={pepDisplay} unit="ms" accentColor={drive.color} />
      }
      coachingCue={coachingCue}
      coachingPrefix={isIntuitive ? 'Feel' : isFrontier ? 'Frontier' : 'Coupling'}
      coachingAccentColor={drive.color}
      haloAccentHex={drive.color}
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
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<ViewMode>
                ariaLabel={isIntuitive ? 'View' : 'Spark-Thud view'}
                options={[
                  { value: 'ENSEMBLE', label: isIntuitive ? 'Averaged beat' : 'Ensemble' },
                  { value: 'LIVE', label: isIntuitive ? 'Live signal' : 'Live scope' }
                ]}
                value={view}
                onChange={setView}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<EnsembleN>
                ariaLabel={isIntuitive ? 'How many beats to average' : 'Beats averaged'}
                options={[
                  { value: 8, label: '8' },
                  { value: 12, label: '12' },
                  { value: 16, label: '16' }
                ]}
                value={ensembleN}
                onChange={setEnsembleN}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={beatCue}
                onClick={() => setBeatCue(v => !v)}
                icon={beatCue ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                label={beatCue ? (isIntuitive ? 'Beat sound on' : 'Beat cue on') : isIntuitive ? 'Beat sound off' : 'Beat cue off'}
                accent="violet"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'A soft tick-tock on every heartbeat (off by default, one click to mute)' : 'Soft spark→thud pair on every detected beat (off by default; one click to mute)'}
              />
              <ActionToggleButton
                onClick={handleHearSparkThud}
                icon={<Volume2 className="w-3.5 h-3.5" />}
                label={hasReading ? `Hear ${Math.round(pep)}ms` : isIntuitive ? 'Hear an example' : 'Hear 95ms demo'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Play your spark-to-thud gap as sound, once' : 'Play your spark → valve-opening delay once'}
              />
              <ActionToggleButton
                active={!!frozen}
                onClick={toggleFreeze}
                icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-52 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          {view === 'ENSEMBLE' ? (
            <CanvasStage
              mode="ondemand"
              redrawKey={`${shownEnsemble?.version ?? 0}-${isDarkMode}-${isIntuitive}`}
              onDraw={drawEnsemble}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Your averaged heartbeat: electrical spark and the chest thud after it' : 'Beat-locked averaged ECG and seismocardiogram with Q-onset and aortic-opening markers'}
            />
          ) : (
            <CanvasStage
              mode={frozen ? 'ondemand' : 'continuous'}
              maxFps={30}
              redrawKey={`${!!frozen}-${isDarkMode}-${isIntuitive}`}
              onDraw={drawLive}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Live electrical and chest motion signals' : 'Live ECG and seismocardiogram Z-axis wipe scope'}
            />
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Spark → Thud gap' : 'PEP (Q → AO)'}
            value={pepDisplay}
            unit="ms"
            sublabel={source === 'ESTIMATE' ? (isIntuitive ? 'Rough guess' : 'Rough estimate') : isIntuitive ? 'Electrical go to valve open' : 'Q-onset to aortic opening'}
            accentColor={drive.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Compared with your rest' : zScore !== null ? 'vs. Rest (z)' : 'R → AO'}
            value={
              zScore !== null
                ? isIntuitive
                  ? zScore <= -1.5 ? 'Quicker' : zScore >= 1.5 ? 'Slower' : 'Usual'
                  : `${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)}`
                : isIntuitive
                  ? 'Not set'
                  : rAo !== null ? Math.round(rAo) : '--'
            }
            unit={zScore === null && !isIntuitive && rAo !== null ? 'ms' : undefined}
            sublabel={
              baseline
                ? isIntuitive
                  ? `Your rest: about ${Math.round(baseline.mean)} ms`
                  : `Rest ${Math.round(baseline.mean)} ± ${Math.round(baseline.sd)} ms`
                : isIntuitive ? 'Tap “Learn my rest”' : 'Reads ~20–40 ms below PEP'
            }
            accentColor={drive.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Share of each beat' : 'PEP / RR'}
            value={pepRrPct !== null ? pepRrPct.toFixed(1) : '--'}
            unit="%"
            sublabel={meanRr > 0 ? (isIntuitive ? `beat lasts ${Math.round(meanRr)} ms` : `RR ${Math.round(meanRr)} ms`) : isIntuitive ? 'Waiting for beats' : 'Needs beats'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Signal clarity' : 'Ensemble quality'}
            value={source === 'ENSEMBLE' || beatsUsed > 0 ? quality : '--'}
            unit="%"
            sublabel={`${beatsUsed} beats${shownEnsemble && shownEnsemble.rejectedRecent > 0 ? ` · ${shownEnsemble.rejectedRecent} skipped` : ''}`}
            accentColor={quality >= 70 ? TEAL : quality >= 50 ? AMBER : SLATE}
            isDarkMode={isDarkMode}
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={`text-[11px] font-medium ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              {isIntuitive ? 'Last 5 minutes' : 'PEP trend · rolling median'}
              {slope !== null && (
                <span className="ml-2 tabular-nums" style={{ color: SLATE }}>
                  {isIntuitive
                    ? Math.abs(slope) < 1 ? '· holding steady' : slope > 0 ? '· settling down' : '· speeding up'
                    : `· ${slope >= 0 ? '+' : ''}${slope.toFixed(1)} ms/min`}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <ActionToggleButton
                active={calibStart !== null}
                onClick={startCalibration}
                icon={<Target className="w-3.5 h-3.5" />}
                label={
                  calibStart !== null
                    ? isIntuitive ? `Learning ${calibRemaining}s · Cancel` : `Calibrating ${calibRemaining}s · Cancel`
                    : baseline
                      ? isIntuitive ? 'Relearn my rest' : 'Recalibrate rest'
                      : isIntuitive ? 'Learn my rest (1 min)' : 'Calibrate rest (60s)'
                }
                accent="emerald"
                isDarkMode={isDarkMode}
                disabled={!!frozen}
                title={isIntuitive ? 'Sit still for a minute so readings compare with your own normal' : 'Record a 60 s resting baseline so readings compare against your own normal'}
              />
              {baseline && calibStart === null && (
                <ActionToggleButton
                  onClick={clearBaseline}
                  label={isIntuitive ? 'Forget my rest' : 'Clear baseline'}
                  accent="rose"
                  isDarkMode={isDarkMode}
                />
              )}
              <ActionToggleButton
                onClick={logToMemory}
                icon={logged ? <Check className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                label={logged ? 'Saved' : isIntuitive ? 'Save to my history' : 'Log to Memory'}
                accent="cyan"
                isDarkMode={isDarkMode}
                disabled={source !== 'ENSEMBLE'}
                title={isIntuitive ? 'Save this reading to your history' : 'Save this PEP snapshot into Coherence Memory'}
              />
            </div>
          </div>
          <div
            className={`w-full h-16 rounded-lg border overflow-hidden ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <CanvasStage
              mode="ondemand"
              redrawKey={`${smoothed.length}-${smoothed[smoothed.length - 1]?.t ?? 0}-${baseline?.timestamp ?? 0}-${isDarkMode}-${isIntuitive}`}
              onDraw={drawTrend}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Your spark-to-thud gap over the last 5 minutes' : 'Five-minute PEP trend with personal resting band'}
            />
          </div>
        </div>

        {/* Weissler PEP/LVET Contractility & Stroke-Volume Ratio */}
        {(() => {
          const hr = meanRr > 0 ? 60000 / meanRr : safe(bpm, diagnostics?.meanHr || 0);
          const lvetEstMs = hr > 30 ? Math.max(180, Math.min(380, 413 - 1.7 * hr)) : 0;
          const pepLvet = hasReading && lvetEstMs > 0 ? pep / lvetEstMs : null;
          return (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-mono tabular-nums ${
                isDarkMode ? 'bg-slate-950/50 border-slate-800/80 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <div>
                <span className="text-[10px] uppercase text-slate-500 mr-2">Systolic Contractility Index</span>
                <span className="text-slate-400">
                  PEP {hasReading ? `${Math.round(pep)} ms` : '—'} · Weissler LVET{' '}
                  {lvetEstMs > 0 ? `${Math.round(lvetEstMs)} ms` : '—'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] uppercase text-slate-500">PEP/LVET</span>
                <span
                  className={`font-semibold ${
                    pepLvet === null
                      ? 'text-slate-500'
                      : pepLvet <= 0.42
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                  }`}
                >
                  {pepLvet !== null ? pepLvet.toFixed(2) : '—'}
                </span>
                <span className="text-[10px] text-slate-500">(ref 0.28–0.40)</span>
              </div>
            </div>
          );
        })()}

        <DualLensPanel
          laymanTitle="The split-second gap between spark and thud"
          laymanBody="Each beat starts with an electrical 'go' signal (the spark). A moment later the aortic valve snaps open and blood launches out (the thud). Adrenaline shortens that gap; calm lengthens it. We average a dozen beats so one wobble doesn't fool the reading."
          laymanTakeaway="Calibrate once while relaxed, then watch whether your gap is quicker or slower than your own normal."
          classicalTitle="Pre-Ejection Period (Sympathetic Inotropy)"
          classicalBody="R-peaks are detected on the raw ECG stream. ECG and SCG Z-axis epochs (−120 to +420 ms) are R-locked onto a 2 ms grid; ectopic (ΔRR > 25%) and motion-corrupted beats are rejected and the remainder are ensemble-averaged. Q-onset is found by walking back from the steepest QRS upstroke; aortic opening (AO) is the dominant systolic SCG deflection 40–220 ms after R. PEP is mainly driven by β-adrenergic contractility, but also shortens with higher preload and lengthens with lower preload or higher afterload, so compare against your own posture-matched baseline."
          classicalFormula="PEP = t(SCG_AO) − t(ECG_Q-onset)   ·   R→AO ≈ PEP − QR   [typical rest PEP: 80–120 ms]"
          frontierTitle="Electromechanical Transduction Bridge"
          frontierBody="The spark-to-thud interval is the time bioelectric excitation needs to become helical myocardial torsion and pressure strong enough to open the aortic valve. Expressed as a share of the cardiac cycle (PEP/RR), it gives a rate-normalised view of how tightly the heart's electrical and mechanical rhythms are coupled moment to moment."
          frontierCitation="Cacioppo et al. (1994) Psychophysiology; Inan et al. (2015) IEEE JBHI — SCG ensemble averaging"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
