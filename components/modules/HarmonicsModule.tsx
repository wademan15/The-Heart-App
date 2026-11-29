import React, { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import { Music, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout, GlobalLensContext, ScienceLens } from '../shared/DualLensCard';
import { audioArbiter, createAudioContext } from '../../services/audioArbiter';
import { DiagnosticsMetrics, HarmonicMetrics, TuningSystem } from '../../types';
import { CgsaSeparationPanel } from './research/ResearchTelemetryStrips';
import {
  ARTIFACT_CENTS,
  BeatClassification,
  classifyBeat,
  getScaleDegrees,
  lissajousPair,
  snapToTemperament
} from '../../services/harmonicTemperaments';
import { SpectrumFluid, traceMonotoneSpline } from '../../services/superfluidSpectrum';

interface Props {
  metrics: HarmonicMetrics;
  diagnostics?: DiagnosticsMetrics;
  onSetTuningSystem: (system: TuningSystem) => void;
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

const TUNING_OPTIONS: { id: TuningSystem; label: string }[] = [
  { id: 'JUST_INTONATION', label: 'Just Intonation (Pure)' },
  { id: 'PYTHAGOREAN', label: 'Pythagorean (3:2 stack)' },
  { id: 'MEANTONE', label: 'Meantone (¼ Comma)' },
  { id: 'WELL_TEMPERED', label: 'Werckmeister III' },
  { id: '12_TET', label: '12-TET (Modern)' },
  { id: '19_EDO', label: '19-EDO (Microtonal)' }
];

const MAX_BEATS = 240;
const SMOOTH_BEATS = 16;
const EMA_ALPHA = 2 / (SMOOTH_BEATS + 1);
const LOCK_CENTS = 10;
const HIST_RANGE = 240; // ± cents shown in session histogram
const HIST_BIN = 10;

// Accent tiers with hysteresis so colour never flickers beat to beat.
const TIERS = [
  { hex: '#06b6d4', rgb: [6, 182, 212] },
  { hex: '#10b981', rgb: [16, 185, 129] },
  { hex: '#f59e0b', rgb: [245, 158, 11] }
];
const TIER_UP = [0, 62, 82];
const TIER_DOWN = [0, 52, 74];

interface RawBeat {
  prevRr: number;
  rr: number;
}

const LENS_COPY: Record<
  ScienceLens,
  {
    subtitle: string;
    dominant: string;
    consonance: string;
    lock: string;
    balance: string;
    root: string;
    artifacts: string;
    histTitle: string;
    timeTitle: string;
    cue: (dominant: string, cons: number, slowPct: number) => string;
  }
> = {
  INTUITIVE: {
    subtitle: 'How musically your heartbeats step',
    dominant: 'Main Note Step',
    consonance: 'Sweetness',
    lock: 'Right In Tune',
    balance: 'Slowing / Quickening',
    root: 'Your Heart Note',
    artifacts: 'Skipped Beats',
    histTitle: 'How big each beat-to-beat step was',
    timeTitle: 'Steps you played most',
    cue: (d, c) =>
      c >= 75
        ? `Your heartbeat is stepping cleanly (${d}). Keep the breath slow and even.`
        : 'Soften the exhale and let each breath be a little longer. Smooth steps sound sweeter.'
  },
  CLASSICAL: {
    subtitle: 'Beat-to-beat RR ratio in cents',
    dominant: 'Dominant Interval',
    consonance: 'Consonance (16-beat)',
    lock: 'Lock ±10 ¢',
    balance: 'Decel / Accel',
    root: 'Drone Root (HR × 256)',
    artifacts: 'Artifacts > 454 ¢',
    histTitle: 'Signed Δ¢ distribution (RRₙ / RRₙ₋₁)',
    timeTitle: 'Interval occupancy',
    cue: (d, c, s) =>
      `Dominant ${d}, consonance ${c.toFixed(0)}%. ${s.toFixed(0)}% of beats lengthened (vagal deceleration).`
  },
  FRONTIER: {
    subtitle: 'Autonomic phase-ratio consonance',
    dominant: 'Phase-Lock Mode',
    consonance: 'Harmonic Coupling',
    lock: 'Stationary Orbit',
    balance: 'Expansion / Contraction',
    root: 'Carrier Root',
    artifacts: 'Broken Orbits',
    histTitle: 'Phase-ratio spectrum around the 1:1 attractor',
    timeTitle: 'Mode residence time',
    cue: (d, c) =>
      c >= 75
        ? `Closed ${d} orbit. Low-integer phase locking is holding.`
        : 'Orbit is open. Slow resonant breathing tends to pull the ratio back toward 1:1.'
  }
};

const createHallImpulse = (ctx: AudioContext, duration = 2.8, decay = 2.4): AudioBuffer => {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * duration);
  const impulse = ctx.createBuffer(2, length, rate);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);
  for (let i = 0; i < length; i++) {
    const env = Math.pow(1 - i / length, decay);
    left[i] = (Math.random() * 2 - 1) * env;
    right[i] = (Math.random() * 2 - 1) * env;
  }
  return impulse;
};

export const HarmonicsModule: React.FC<Props> = ({
  metrics,
  diagnostics,
  onSetTuningSystem,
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
  const copy = LENS_COPY[globalLens] || LENS_COPY.CLASSICAL;
  const isIntuitive = globalLens === 'INTUITIVE';
  const p = (a: string, b: string) => (isIntuitive ? a : b);
  const tuning = metrics.tuningSystem;

  // ---------- Beat ingestion (module-local history; analyzer history is always empty) ----------
  const rawBeatsRef = useRef<RawBeat[]>([]);
  const lastKeyRef = useRef('');
  const [beatVersion, setBeatVersion] = useState(0);

  useEffect(() => {
    const ci = metrics.currentInterval;
    if (!ci || !(ci.baseHz > 0) || !(ci.targetHz > 0)) return;
    // Analyzer reports baseHz/targetHz as 60000 / RR (i.e. BPM), so recover RR in ms.
    const prevRr = 60000 / ci.baseHz;
    const rr = 60000 / ci.targetHz;
    if (!Number.isFinite(prevRr) || !Number.isFinite(rr)) return;
    const key = `${prevRr.toFixed(2)}|${rr.toFixed(2)}`;
    if (key === lastKeyRef.current) return;
    lastKeyRef.current = key;
    const buf = rawBeatsRef.current;
    buf.push({ prevRr, rr });
    if (buf.length > MAX_BEATS) buf.splice(0, buf.length - MAX_BEATS);
    setBeatVersion((v) => v + 1);
  }, [metrics.currentInterval]);

  const resetSession = useCallback(() => {
    rawBeatsRef.current = [];
    setBeatVersion((v) => v + 1);
  }, []);

  // Re-classify the whole buffer whenever temperament changes, so the selector is never cosmetic.
  const beats: BeatClassification[] = useMemo(
    () => rawBeatsRef.current.map((b) => classifyBeat(b.prevRr, b.rr, tuning)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [beatVersion, tuning]
  );

  const stats = useMemo(() => {
    const valid = beats.filter((b) => !b.isArtifact);
    let ema: number | null = null;
    for (const b of valid) ema = ema === null ? b.consonance : ema + EMA_ALPHA * (b.consonance - ema);
    const recent = valid.slice(-SMOOTH_BEATS);
    const counts = new Map<string, number>();
    for (const b of recent) counts.set(b.degree.name, (counts.get(b.degree.name) || 0) + 1);
    let dominant: { name: string; cents: number } | null = null;
    let domCount = 0;
    for (const b of recent) {
      const c = counts.get(b.degree.name) || 0;
      if (c > domCount) {
        domCount = c;
        dominant = { name: b.degree.name, cents: b.degree.cents };
      }
    }
    const occupancy = new Map<string, number>();
    for (const b of valid) occupancy.set(b.degree.name, (occupancy.get(b.degree.name) || 0) + 1);
    const occupancyList = [...occupancy.entries()]
      .map(([name, n]) => ({ name, pct: (n / Math.max(1, valid.length)) * 100 }))
      .sort((a, b) => b.pct - a.pct)
      .slice(0, 5);
    const locked = valid.filter((b) => Math.abs(b.deviation) <= LOCK_CENTS).length;
    const slowing = valid.filter((b) => b.signedCents > 0).length;
    const speeding = valid.filter((b) => b.signedCents < 0).length;
    const moved = Math.max(1, slowing + speeding);
    return {
      n: beats.length,
      nValid: valid.length,
      artifacts: beats.length - valid.length,
      consonance: ema ?? 0,
      dominant,
      occupancyList,
      lockPct: valid.length ? (locked / valid.length) * 100 : 0,
      slowPct: (slowing / moved) * 100,
      speedPct: (speeding / moved) * 100,
      last: beats.length ? beats[beats.length - 1] : null
    };
  }, [beats]);

  const isStandby = stats.nValid === 0;

  // Tier with hysteresis
  const tierRef = useRef(0);
  const tier = useMemo(() => {
    let t = tierRef.current;
    const c = stats.consonance;
    while (t < 2 && c >= TIER_UP[t + 1]) t++;
    while (t > 0 && c < TIER_DOWN[t]) t--;
    tierRef.current = isStandby ? 0 : t;
    return tierRef.current;
  }, [stats.consonance, isStandby]);
  const accentColor = TIERS[tier].hex;

  // Heart-rate-derived drone root, smoothed and snapped to the temperament.
  const hrHzRef = useRef<number | null>(null);
  const rootInfo = useMemo(() => {
    const ci = metrics.currentInterval;
    if (ci && ci.targetHz > 0) {
      const hz = ci.targetHz / 60; // BPM -> beats per second
      hrHzRef.current = hrHzRef.current === null ? hz : hrHzRef.current + 0.1 * (hz - hrHzRef.current);
    }
    const raw = (hrHzRef.current ?? 1) * 256;
    return { raw, ...snapToTemperament(raw, tuning) };
  }, [metrics.currentInterval, tuning]);

  const intervalCents = stats.dominant?.cents ?? 0;
  const harmonicHz = rootInfo.hz * Math.pow(2, intervalCents / 1200);

  // ---------- Refs for rAF / audio ----------
  const pairRef = useRef<[number, number]>([1, 1]);
  pairRef.current = lissajousPair(intervalCents);
  const tierRgbRef = useRef(TIERS[0].rgb);
  tierRgbRef.current = TIERS[tier].rgb;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;
  const standbyRef = useRef(isStandby);
  standbyRef.current = isStandby;
  const animRef = useRef({
    phase: 0,
    from: [1, 1] as [number, number],
    to: [1, 1] as [number, number],
    mix: 1,
    rgb: [6, 182, 212]
  });

  // ---------- Audio ----------
  const [isAudioActive, setIsAudioActive] = useState(false);
  const [volume, setVolume] = useState(0.35);
  const [pluckOn, setPluckOn] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const voicesRef = useRef<{
    root: OscillatorNode;
    sub: OscillatorNode;
    harmonic: OscillatorNode;
    master: GainNode;
    reverb: ConvolverNode;
  } | null>(null);
  const freqRef = useRef({ root: rootInfo.hz, harmonic: harmonicHz });
  freqRef.current = { root: rootInfo.hz, harmonic: harmonicHz };
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  const shutdownAudio = useCallback(() => {
    const ctx = audioCtxRef.current;
    const voices = voicesRef.current;
    if (voices && ctx) {
      try {
        voices.master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        setTimeout(() => {
          try {
            voices.root.stop();
            voices.sub.stop();
            voices.harmonic.stop();
          } catch {
            // already stopped
          }
          ctx.close().catch(() => {});
        }, 200);
      } catch {
        ctx.close().catch(() => {});
      }
    } else if (ctx) {
      ctx.close().catch(() => {});
    }
    voicesRef.current = null;
    audioCtxRef.current = null;
    setIsAudioActive(false);
    audioArbiter.release('harmonics_drone');
  }, []);

  const startAudio = useCallback(() => {
    const ctx = createAudioContext();
    if (!ctx) return;
    audioCtxRef.current = ctx;
    audioArbiter.claim('harmonics_drone', 'DRONE');

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = createHallImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    reverb.connect(wet);
    wet.connect(master);

    const { root: rootHz, harmonic: harmHz } = freqRef.current;
    const root = ctx.createOscillator();
    root.type = 'triangle';
    root.frequency.value = rootHz;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = rootHz * 0.5;
    const harmonic = ctx.createOscillator();
    harmonic.type = 'sine';
    harmonic.frequency.value = harmHz;

    const gRoot = ctx.createGain(); gRoot.gain.value = 0.2;
    const gSub = ctx.createGain(); gSub.gain.value = 0.32;
    const gHarm = ctx.createGain(); gHarm.gain.value = 0.18;
    root.connect(gRoot);
    sub.connect(gSub);
    harmonic.connect(gHarm);
    [gRoot, gSub, gHarm].forEach((g) => {
      g.connect(master);
      g.connect(reverb);
    });

    const t = ctx.currentTime;
    root.start(t);
    sub.start(t);
    harmonic.start(t);
    master.gain.setTargetAtTime(volumeRef.current, t, 0.8);

    voicesRef.current = { root, sub, harmonic, master, reverb };
    setIsAudioActive(true);
  }, []);

  const toggleAudio = useCallback(() => {
    if (audioCtxRef.current) shutdownAudio();
    else startAudio();
  }, [shutdownAudio, startAudio]);

  useEffect(() => {
    const unregister = audioArbiter.register('harmonics_drone', 'DRONE', shutdownAudio);
    return () => {
      unregister();
      shutdownAudio();
    };
  }, [shutdownAudio]);

  useEffect(() => {
    if (!isPowered && isAudioActive) shutdownAudio();
  }, [isPowered, isAudioActive, shutdownAudio]);

  // Slow, temperament-snapped retune (no per-beat wobble).
  useEffect(() => {
    const ctx = audioCtxRef.current;
    const v = voicesRef.current;
    if (!isAudioActive || !ctx || !v) return;
    const t = ctx.currentTime;
    v.root.frequency.setTargetAtTime(rootInfo.hz, t, 0.9);
    v.sub.frequency.setTargetAtTime(rootInfo.hz * 0.5, t, 0.9);
    v.harmonic.frequency.setTargetAtTime(harmonicHz, t, 0.7);
  }, [rootInfo.hz, harmonicHz, isAudioActive]);

  useEffect(() => {
    const ctx = audioCtxRef.current;
    const v = voicesRef.current;
    if (!isAudioActive || !ctx || !v) return;
    v.master.gain.setTargetAtTime(volume, ctx.currentTime, 0.15);
  }, [volume, isAudioActive]);

  // Optional soft per-beat pluck (off by default).
  useEffect(() => {
    const ctx = audioCtxRef.current;
    const v = voicesRef.current;
    if (!pluckOn || !isAudioActive || !ctx || !v || !stats.last || stats.last.isArtifact) return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freqRef.current.root * Math.pow(2, stats.last.degree.cents / 1200) * 2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 1.4);
      osc.connect(g);
      g.connect(v.master);
      g.connect(v.reverb);
      osc.start(t);
      osc.stop(t + 1.5);
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beatVersion]);

  // ---------- Calm Lissajous phase orbit (30 fps, slow morph) ----------
  const drawInterferometer = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    ctx.fillStyle = dark ? '#050811' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.37;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.1)' : 'rgba(15,23,42,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.moveTo(cx - radius - 8, cy);
    ctx.lineTo(cx + radius + 8, cy);
    ctx.moveTo(cx, cy - radius - 8);
    ctx.lineTo(cx, cy + radius + 8);
    ctx.stroke();

    const a = animRef.current;
    const target = pairRef.current;
    if (target[0] !== a.to[0] || target[1] !== a.to[1]) {
      a.from = a.mix >= 0.5 ? a.to : a.from;
      a.to = target;
      a.mix = 0;
    }
    a.mix = Math.min(1, a.mix + dt / 2.0); // 2 s crossfade between figures
    a.phase += dt * 0.12; // constant, slow rotation
    const goal = tierRgbRef.current;
    const k = Math.min(1, dt * 0.8);
    a.rgb = a.rgb.map((c, i) => c + (goal[i] - c) * k);
    const [r, g, b] = a.rgb.map((c) => Math.round(c));
    const baseAlpha = standbyRef.current ? 0.18 : 0.7;

    const drawFigure = (pair: [number, number], alpha: number) => {
      if (alpha < 0.01) return;
      const [p, q] = pair;
      const steps = 360 + (p + q) * 24;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * Math.PI * 2;
        const x = cx + Math.sin(p * t + a.phase) * radius;
        const y = cy + Math.sin(q * t) * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
    };
    const ease = a.mix * a.mix * (3 - 2 * a.mix);
    drawFigure(a.from, baseAlpha * (1 - ease));
    drawFigure(a.to, baseAlpha * ease);

    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = dark ? 'rgba(148,163,184,0.7)' : 'rgba(71,85,105,0.8)';
    ctx.fillText(`${a.to[0]}:${a.to[1]}`, 10, height - 10);
  }, []);

  // ---------- Session interval distribution (superfluid 60 fps) ----------
  const histDataRef = useRef({ beats, tuning, isDarkMode, nValid: stats.nValid, isIntuitive });
  histDataRef.current = { beats, tuning, isDarkMode, nValid: stats.nValid, isIntuitive };
  const histFluidRef = useRef({
    bins: new SpectrumFluid({ omega: 5.6, floor: 0 }),
    grid: new Float32Array(0),
    target: new Float32Array(0),
    xs: new Float32Array(0),
    ys: new Float32Array(0)
  });

  const drawHistogram = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { beats: curBeats, tuning: curTuning, isDarkMode: dark, nValid, isIntuitive: intu } = histDataRef.current;
    const fl = histFluidRef.current;
    ctx.fillStyle = dark ? '#050811' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);
    const padL = 8;
    const padR = 8;
    const padT = 14;
    const padB = 20;
    const w = width - padL - padR;
    const h = height - padT - padB;
    const baseY = padT + h;
    const xOf = (c: number) => padL + ((c + HIST_RANGE) / (2 * HIST_RANGE)) * w;

    // Scale degree guides (mirrored for slowing/speeding)
    const degrees = getScaleDegrees(curTuning).filter((d) => d.cents <= HIST_RANGE);
    ctx.font = '9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const d of degrees) {
      for (const sign of d.cents === 0 ? [1] : [-1, 1]) {
        const x = xOf(sign * d.cents);
        ctx.strokeStyle = dark ? 'rgba(245,158,11,0.28)' : 'rgba(217,119,6,0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, baseY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = dark ? 'rgba(245,158,11,0.75)' : 'rgba(180,83,9,0.85)';
        ctx.fillText(d.short, x, padT - 4);
      }
    }

    const nBins = Math.round((2 * HIST_RANGE) / HIST_BIN);
    if (!curBeats.length) {
      fl.bins.reset();
    } else {
      if (fl.grid.length < nBins) {
        fl.grid = new Float32Array(nBins);
        fl.target = new Float32Array(nBins);
        fl.xs = new Float32Array(nBins);
        fl.ys = new Float32Array(nBins);
      }
      fl.target.fill(0, 0, nBins);
      for (let i = 0; i < nBins; i++) fl.grid[i] = -HIST_RANGE + (i + 0.5) * HIST_BIN;
      for (const bt of curBeats) {
        if (bt.isArtifact) continue;
        const c = Math.max(-HIST_RANGE, Math.min(HIST_RANGE - 0.001, bt.signedCents));
        fl.target[Math.floor((c + HIST_RANGE) / HIST_BIN)] += 1;
      }
      let maxBin = 1;
      for (let i = 0; i < nBins; i++) {
        if (fl.target[i] > maxBin) maxBin = fl.target[i];
      }
      fl.bins.step(fl.grid.subarray(0, nBins), fl.target.subarray(0, nBins), dt);
      const drawnMax = Math.max(maxBin, fl.bins.maxIn(-Infinity, Infinity));
      const ceil = Math.max(1, fl.bins.stepCeiling(drawnMax * 1.08, dt, 5.5, 1.3));
      const bw = w / nBins;

      // Subtle translucent smoothed bars underneath
      for (let i = 0; i < nBins; i++) {
        const v = fl.bins.values[i] ?? 0;
        if (v <= 0.01) continue;
        const bh = (v / ceil) * h;
        const center = fl.grid[i];
        ctx.fillStyle = center >= 0
          ? dark ? 'rgba(16,185,129,0.22)' : 'rgba(5,150,105,0.20)'
          : dark ? 'rgba(6,182,212,0.22)' : 'rgba(8,145,178,0.20)';
        ctx.fillRect(padL + i * bw + 0.5, baseY - bh, Math.max(1, bw - 1), bh);
      }

      // Superfluid monotone spline envelope clipped cleanly at 0¢ (cyan left / emerald right)
      for (let i = 0; i < nBins; i++) {
        fl.xs[i] = xOf(fl.grid[i]);
        fl.ys[i] = baseY - (Math.max(0, fl.bins.values[i] ?? 0) / ceil) * h;
      }
      const xZero = xOf(0);
      const drawHalf = (clipX: number, clipW: number, strokeHex: string, fillTop: string, fillMid: string) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(clipX, padT - 2, clipW, h + 4);
        ctx.clip();

        const grad = ctx.createLinearGradient(0, padT, 0, baseY);
        grad.addColorStop(0, fillTop);
        grad.addColorStop(0.75, fillMid);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.beginPath();
        ctx.moveTo(fl.xs[0], baseY);
        traceMonotoneSpline(ctx, fl.xs, fl.ys, nBins, true);
        ctx.lineTo(fl.xs[nBins - 1], baseY);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        traceMonotoneSpline(ctx, fl.xs, fl.ys, nBins);
        ctx.strokeStyle = strokeHex;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = dark ? 0.2 : 0.12;
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.9;
        ctx.stroke();
        ctx.restore();
      };

      drawHalf(
        padL,
        Math.max(0, xZero - padL),
        dark ? '#22d3ee' : '#0891b2',
        dark ? 'rgba(34,211,238,0.30)' : 'rgba(8,145,178,0.22)',
        dark ? 'rgba(34,211,238,0.08)' : 'rgba(8,145,178,0.06)'
      );
      drawHalf(
        xZero,
        Math.max(0, padL + w - xZero),
        dark ? '#34d399' : '#059669',
        dark ? 'rgba(52,211,153,0.30)' : 'rgba(5,150,105,0.22)',
        dark ? 'rgba(52,211,153,0.08)' : 'rgba(5,150,105,0.06)'
      );
    }

    // Axis
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.3)' : 'rgba(71,85,105,0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, baseY + 0.5);
    ctx.lineTo(padL + w, baseY + 0.5);
    ctx.stroke();
    ctx.fillStyle = dark ? 'rgba(148,163,184,0.75)' : 'rgba(71,85,105,0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(intu ? '← quicker' : `−${HIST_RANGE}¢ quicker`, padL, height - 6);
    ctx.textAlign = 'right';
    ctx.fillText(intu ? 'slower →' : `slower +${HIST_RANGE}¢`, padL + w, height - 6);
    ctx.textAlign = 'center';
    ctx.fillText(intu ? `${nValid} beats` : `n=${nValid}`, padL + w / 2, height - 6);

    if (!curBeats.length) {
      ctx.fillText('No beats yet', padL + w / 2, padT + h / 2);
    }
  }, []);

  const last = stats.last;
  const dev = last && !last.isArtifact ? last.deviation : 0;
  const clampedDev = Math.max(-50, Math.min(50, dev));
  const devPct = ((clampedDev + 50) / 100) * 100;
  const dominantName = stats.dominant?.name ?? 'Standby';
  const tuningLabel = TUNING_OPTIONS.find((t) => t.id === tuning)?.label ?? tuning;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Heartbeat Music', empirical: 'Bio-Harmonics' }}
      subtitle={copy.subtitle}
      icon={<Music style={{ color: accentColor }} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      coachingCue={isStandby ? undefined : copy.cue(dominantName, stats.consonance, stats.slowPct)}
      coachingAccentColor={accentColor}
      headerContent={
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
          <span style={{ color: accentColor }} className="transition-colors duration-1000">
            {dominantName}
          </span>
          {!isStandby && (
            <>
              <span aria-hidden="true">·</span>
              <span>{rootInfo.note}</span>
            </>
          )}
        </div>
      }
      audioOverride={{
        active: isAudioActive,
        onToggle: toggleAudio,
        onStop: shutdownAudio,
        onPreempt: shutdownAudio,
        profileLabel: isIntuitive ? `Heart drone · ${tuningLabel}` : `Bio-Harmonic Drone · ${tuningLabel}`,
        tuningSummary: isStandby
          ? p('Waiting for heartbeats', 'Awaiting heartbeats')
          : isIntuitive
            ? `Note ${rootInfo.note} + ${dominantName}`
            : `${rootInfo.note} ${rootInfo.hz.toFixed(1)} Hz + ${dominantName}`
      }}
    >
      <div className="space-y-4">
        {/* Temperament + audio controls */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-slate-400 mr-1" htmlFor={`${id}-tuning`}>
            {p('Musical scale', 'Temperament')}
          </label>
          <select
            id={`${id}-tuning`}
            value={tuning}
            onChange={(e) => onSetTuningSystem(e.target.value as TuningSystem)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-mono ${
              isDarkMode ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            {TUNING_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <div className="flex-1" />
          <button
            type="button"
            onClick={toggleAudio}
            aria-pressed={isAudioActive}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-mono transition-colors ${
              isAudioActive
                ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-400'
                : isDarkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-300'
                  : 'border-slate-300 bg-white text-slate-700'
            }`}
            title={isAudioActive ? p('Turn the sound off', 'Mute drone') : p('Play a soft tone that follows your heart', 'Play drone')}
          >
            {isAudioActive ? <Volume2 size={13} /> : <VolumeX size={13} />}
            {isAudioActive ? p('Sound on', 'Drone On') : p('Sound off', 'Drone Off')}
          </button>
          {isAudioActive && (
            <>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.01}
                value={volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                aria-label={p('Sound volume', 'Drone volume')}
                className="w-20 accent-emerald-500"
              />
              <label className="flex items-center gap-1 text-[11px] font-mono text-slate-400 cursor-pointer">
                <input type="checkbox" checked={pluckOn} onChange={(e) => setPluckOn(e.target.checked)} />
                {p('Pluck on each beat', 'Beat pluck')}
              </label>
            </>
          )}
        </div>

        {/* Lissajous phase orbit */}
        <div
          className={`h-56 w-full rounded-lg border overflow-hidden relative ${
            isDarkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <CanvasStage
            onDraw={drawInterferometer}
            isMinimized={isMinimized}
            isPowered={isPowered}
            maxFps={30}
            ariaLabel={p('Looping shape drawn by your main heartbeat step', 'Lissajous orbit of the dominant heartbeat interval')}
          />
          {isStandby && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span className="text-xs font-mono text-slate-500">{p('Waiting for a few heartbeats in a row…', 'Waiting for consecutive heartbeats...')}</span>
            </div>
          )}
        </div>

        {/* Deviation from nearest scale degree */}
        <div className={`rounded-lg border p-3 ${isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
          <div className="flex items-center justify-between text-[11px] font-mono mb-2">
            <span className="text-slate-400">
              {p('Last beat vs', 'Last beat vs')} {last && !last.isArtifact ? last.degree.name : p('nearest note', 'nearest degree')}
            </span>
            <span className="font-semibold tabular-nums text-slate-300">
              {!last ? '--' : last.isArtifact ? p('Skipped beat', 'Artifact') : isIntuitive ? (dev >= 0 ? 'a bit sharp' : 'a bit flat') : `${dev >= 0 ? '+' : ''}${dev.toFixed(1)} ¢`}
              {last && !last.isArtifact && Math.abs(dev) <= LOCK_CENTS ? (isIntuitive ? ' · right in tune' : ' · In Tune') : ''}
            </span>
          </div>
          <div className={`relative h-2 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="absolute top-0 bottom-0 bg-emerald-500/25 rounded" style={{ left: '40%', width: '20%' }} />
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-400/70" />
            {last && !last.isArtifact && (
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2 border-white"
                style={{
                  left: `${devPct}%`,
                  backgroundColor: accentColor,
                  transition: 'left 700ms ease-out, background-color 1000ms ease'
                }}
              />
            )}
          </div>
          <div className="flex justify-between text-[10px] font-mono text-slate-500 mt-1">
            <span>{p('flat', '-50 ¢')}</span>
            <span>{p('in tune', '0 ¢ Pure')}</span>
            <span>{p('sharp', '+50 ¢')}</span>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={copy.dominant}
            value={stats.dominant ? stats.dominant.name : '--'}
            sublabel={stats.dominant ? (isIntuitive ? 'the step you play most' : `${stats.dominant.cents.toFixed(0)} ¢ · ${pairRef.current[0]}:${pairRef.current[1]}`) : p('Waiting for beats', 'Awaiting beats')}
            accentColor={accentColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.consonance}
            value={isStandby ? '--' : stats.consonance.toFixed(0)}
            unit="%"
            sublabel={tier === 2 ? p('Very sweet', 'Pure Lock') : tier === 1 ? p('Sweet', 'Consonant') : p('Rough', 'Open')}
            accentColor={accentColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.lock}
            value={isStandby ? '--' : stats.lockPct.toFixed(0)}
            unit="%"
            sublabel={`${stats.nValid} beats`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.balance}
            value={isStandby ? '--' : `${stats.slowPct.toFixed(0)} / ${stats.speedPct.toFixed(0)}`}
            unit="%"
            sublabel={p('beats slowing / speeding', 'lengthened / shortened')}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.root}
            value={isStandby ? '--' : isIntuitive ? rootInfo.note : rootInfo.hz.toFixed(1)}
            unit={isIntuitive ? undefined : 'Hz'}
            sublabel={isIntuitive ? 'your heart rate, raised to a musical note' : isStandby ? 'C = 256 Hz reference' : `${rootInfo.note} · raw ${rootInfo.raw.toFixed(1)} Hz`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.artifacts}
            value={String(stats.artifacts)}
            sublabel={isIntuitive ? 'missed or extra beats left out' : `ratio > 1.3 (${ARTIFACT_CENTS} ¢) excluded`}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Session view */}
        <div className={`rounded-lg border p-3 space-y-3 ${isDarkMode ? 'bg-slate-900/40 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono text-slate-400">{copy.histTitle}</span>
            <button
              type="button"
              onClick={resetSession}
              className="flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-slate-200"
              title={p('Start the count over', 'Clear session history')}
            >
              <RotateCcw size={12} /> Reset
            </button>
          </div>
          <div className={`h-32 w-full rounded border overflow-hidden ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
            <CanvasStage
              onDraw={drawHistogram}
              mode="continuous"
              maxFps={60}
              redrawKey={`${beatVersion}|${tuning}|${isDarkMode}|${globalLens}`}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={p('How big each heartbeat step was, with musical notes marked', 'Distribution of beat-to-beat intervals in cents with temperament degrees')}
            />
          </div>
          <div>
            <div className="text-[11px] font-mono text-slate-400 mb-1.5">{copy.timeTitle}</div>
            {stats.occupancyList.length === 0 ? (
              <div className="text-[11px] font-mono text-slate-500">--</div>
            ) : (
              <div className="space-y-1">
                {stats.occupancyList.map((o) => (
                  <div key={o.name} className="flex items-center gap-2 text-[11px] font-mono">
                    <span className="w-32 truncate text-slate-300">{o.name}</span>
                    <div className={`flex-1 h-1.5 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div
                        className="h-full rounded-full bg-emerald-500/70"
                        style={{ width: `${o.pct}%`, transition: 'width 800ms ease-out' }}
                      />
                    </div>
                    <span className="w-10 text-right tabular-nums text-slate-400">{o.pct.toFixed(0)}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Track 4: Coarse-Graining Spectral Analysis (CGSA) — separates 1/f^β fractal floor from true harmonic peaks */}
        {diagnostics && <CgsaSeparationPanel metrics={diagnostics} />}

        <DualLensPanel
          laymanTitle="Is your heart stepping in tune?"
          laymanBody="Each heartbeat is a little longer or shorter than the one before. We treat that step like a musical interval. Small, smooth steps land close to pure notes; jerky steps land between notes."
          laymanTakeaway="Slow, even breathing usually makes the steps smoother and the sound sweeter."
          classicalTitle="Beat-to-Beat RR Ratio in Cents"
          classicalBody="Each pair of consecutive artifact-cleaned RR intervals gives a signed ratio RRₙ/RRₙ₋₁ in cents (+ = deceleration). Its magnitude is mapped to the nearest degree of the selected temperament. At rest the ratio lives within about ±150 ¢, so unison, minor and major seconds dominate. Ratios above 1.3:1 are flagged as missed or ectopic beats instead of being scored as perfect intervals. Consonance is a 16-beat EMA of degree weight × tuning precision."
          classicalFormula="Δ¢ = 1200 · log₂(RRₙ / RRₙ₋₁) · f_root = 256 · HR(Hz), snapped to temperament"
          frontierTitle="Autonomic Phase-Ratio Consonance"
          frontierBody="Treats the cardiac cycle as an oscillator whose successive periods trace closed, low-integer Lissajous orbits when autonomic coupling is stable, and open, drifting orbits when it is not. The temperament acts as the lattice of attractors."
          frontierCitation="Harmonic ratio analysis · Just intonation, meantone, well-temperament and 19-EDO lattices"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
