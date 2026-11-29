import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Heart, RotateCcw, Pause, Play } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';

interface PulseModuleProps {
  id: string;
  index: number;
  bpm: number;
  /** Beat-to-beat RR intervals in ms (one entry per detected heartbeat). */
  rrIntervals?: number[];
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

/* ------------------------------------------------------------------ */
/* Pure beat analytics                                                 */
/* ------------------------------------------------------------------ */

export interface PulseBeat {
  rr: number;
  hr: number;
  /** Seconds relative to the newest beat (newest = 0, older = negative). */
  t: number;
  ectopic: boolean;
}

const RR_MIN = 300;
const RR_MAX = 2000;
const ECTOPIC_TOLERANCE = 0.2; // Malik 20% rule
const BASELINE_WINDOW_MS = 30_000;
const BASELINE_KEY = 'heart.pulse.baseline.v1';
const RESTING_KEY = 'heart.pulse.restingHr.v1';
const WINDOW_OPTIONS = [30, 60, 120] as const;
type WindowBeats = (typeof WINDOW_OPTIONS)[number];
type PlotView = 'HR' | 'RR';

const median = (arr: number[]) => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

const stdDev = (arr: number[]) => {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) * (b - m), 0) / (arr.length - 1));
};

/** Range-gate, flag ectopic beats against a running median of preceding clean beats, and timestamp. */
export const buildBeats = (rrIntervals: number[], maxBeats = 240): PulseBeat[] => {
  const raw = rrIntervals.filter(r => Number.isFinite(r) && r >= RR_MIN && r <= RR_MAX).slice(-maxBeats);
  const out: PulseBeat[] = [];
  const cleanRef: number[] = [];
  for (const rr of raw) {
    const ref = cleanRef.length >= 3 ? median(cleanRef.slice(-5)) : 0;
    const ectopic = ref > 0 && Math.abs(rr - ref) / ref > ECTOPIC_TOLERANCE;
    if (!ectopic) cleanRef.push(rr);
    out.push({ rr, hr: 60000 / rr, t: 0, ectopic });
  }
  let acc = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    out[i].t = -acc / 1000;
    acc += out[i].rr;
  }
  return out;
};

/** Mean peak-to-trough HR excursion across successive respiratory swings (hysteresis turning points). */
const rsaAmplitude = (hr: number[], hysteresis = 1.0): number => {
  if (hr.length < 6) return 0;
  const turns: number[] = [];
  // dir: 1 = rising (tracking a peak), -1 = falling (tracking a trough), 0 = undecided
  let dir = 0;
  let hi = hr[0];
  let lo = hr[0];
  for (let i = 1; i < hr.length; i++) {
    const v = hr[i];
    if (dir === 0) {
      hi = Math.max(hi, v);
      lo = Math.min(lo, v);
      if (v - lo >= hysteresis) {
        dir = 1;
        hi = v;
      } else if (hi - v >= hysteresis) {
        dir = -1;
        lo = v;
      }
    } else if (dir === 1) {
      if (v > hi) hi = v;
      else if (hi - v >= hysteresis) {
        turns.push(hi);
        dir = -1;
        lo = v;
      }
    } else {
      if (v < lo) lo = v;
      else if (v - lo >= hysteresis) {
        turns.push(lo);
        dir = 1;
        hi = v;
      }
    }
  }
  if (turns.length < 2) return 0;
  const swings: number[] = [];
  for (let i = 1; i < turns.length; i++) swings.push(Math.abs(turns[i] - turns[i - 1]));
  return mean(swings);
};

interface StoredBaseline {
  meanHr: number;
  sdHr: number;
  beats: number;
  at: number;
}

interface RestingDay {
  day: string;
  hr: number;
}

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: keep in-memory only */
  }
};

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ------------------------------------------------------------------ */
/* Lens copy                                                           */
/* ------------------------------------------------------------------ */

const LENS_COPY: Record<
  ScienceLens,
  {
    heroLabel: string;
    lastRr: [string, string];
    mean: string;
    rsa: [string, string];
    rmssd: [string, string];
    clean: string;
    resting: string;
    vsBase: string;
  }
> = {
  INTUITIVE: {
    heroLabel: 'Your heart rate right now',
    lastRr: ['Time between beats', 'Latest gap'],
    mean: 'Average pace',
    rsa: ['Breath swing', 'Rise & fall per breath'],
    rmssd: ['Beat-to-beat give', 'Higher = more relaxed'],
    clean: 'Clean beats',
    resting: 'Resting pace',
    vsBase: 'vs your normal'
  },
  CLASSICAL: {
    heroLabel: 'Instantaneous Heart Rate',
    lastRr: ['Last RR Interval', 'NN, artifact-gated'],
    mean: 'Window Mean HR',
    rsa: ['RSA Amplitude', 'Mean peak–trough ΔHR'],
    rmssd: ['RMSSD', 'Successive-diff RMS'],
    clean: 'NN / RR ratio',
    resting: 'Resting HR (daily min, 30 s)',
    vsBase: 'Δ vs baseline'
  },
  FRONTIER: {
    heroLabel: 'Sinoatrial Carrier Rate',
    lastRr: ['Carrier Period', 'Latest cycle'],
    mean: 'Carrier Mean',
    rsa: ['Respiratory Modulation Depth', 'Phase-modulation swing'],
    rmssd: ['Cycle Jitter (RMSSD)', 'Short-term modulation'],
    clean: 'Coherent cycles',
    resting: 'Ground-State Rate',
    vsBase: 'Δ vs ground state'
  }
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export const PulseModule: React.FC<PulseModuleProps> = ({
  id,
  index,
  bpm,
  rrIntervals = [],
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
  const copy = LENS_COPY[globalLens] ?? LENS_COPY.CLASSICAL;

  const [windowBeats, setWindowBeats] = useState<WindowBeats>(60);
  const [view, setView] = useState<PlotView>('HR');
  const [frozenRr, setFrozenRr] = useState<number[] | null>(null);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const [baseline, setBaseline] = useState<StoredBaseline | null>(() => readJson<StoredBaseline | null>(BASELINE_KEY, null));
  const [restingLog, setRestingLog] = useState<RestingDay[]>(() => readJson<RestingDay[]>(RESTING_KEY, []));

  const sourceRr = frozenRr ?? rrIntervals;
  const allBeats = useMemo(() => buildBeats(sourceRr), [sourceRr]);

  const stats = useMemo(() => {
    const win = allBeats.slice(-windowBeats);
    const clean = win.filter(b => !b.ectopic);
    const cleanHr = clean.map(b => b.hr);
    const lastClean = clean.length ? clean[clean.length - 1] : null;

    // Successive differences only between adjacent clean beats
    const diffs: number[] = [];
    for (let i = 1; i < win.length; i++) {
      if (!win[i].ectopic && !win[i - 1].ectopic) diffs.push(win[i].rr - win[i - 1].rr);
    }
    const rmssd = diffs.length ? Math.sqrt(mean(diffs.map(d => d * d))) : 0;

    // Rolling 30 s clean-beat window for settled baseline + resting HR
    const recent30: number[] = [];
    let accMs = 0;
    for (let i = allBeats.length - 1; i >= 0 && accMs < BASELINE_WINDOW_MS; i--) {
      accMs += allBeats[i].rr;
      if (!allBeats[i].ectopic) recent30.push(allBeats[i].hr);
    }
    const settled30 = accMs >= BASELINE_WINDOW_MS * 0.9 && recent30.length >= 15 ? mean(recent30) : null;

    return {
      win,
      clean,
      diffs,
      lastRr: lastClean ? lastClean.rr : bpm > 0 ? 60000 / bpm : 0,
      meanHr: cleanHr.length ? mean(cleanHr) : bpm,
      minHr: cleanHr.length ? Math.min(...cleanHr) : bpm,
      maxHr: cleanHr.length ? Math.max(...cleanHr) : bpm,
      rsa: rsaAmplitude(cleanHr),
      rmssd,
      cleanPct: win.length ? (clean.length / win.length) * 100 : 0,
      settled30,
      settled30Sd: recent30.length > 1 ? stdDev(recent30) : 0,
      settled30Beats: recent30.length
    };
  }, [allBeats, windowBeats, bpm]);

  const liveHr = stats.clean.length ? stats.meanHr : bpm;
  const delta = baseline && bpm > 0 ? bpm - baseline.meanHr : null;

  // Resting HR: lowest settled 30 s mean seen today, written at most every 30 s
  const lastRestWriteRef = useRef(0);
  useEffect(() => {
    if (frozenRr || stats.settled30 === null) return;
    const now = Date.now();
    if (now - lastRestWriteRef.current < 30_000) return;
    lastRestWriteRef.current = now;
    const day = todayKey();
    const value = stats.settled30;
    setRestingLog(prev => {
      const existing = prev.find(d => d.day === day);
      if (existing && existing.hr <= value) return prev;
      const next = [...prev.filter(d => d.day !== day), { day, hr: Math.round(value * 10) / 10 }]
        .sort((a, b) => a.day.localeCompare(b.day))
        .slice(-30);
      writeJson(RESTING_KEY, next);
      return next;
    });
  }, [stats.settled30, frozenRr]);

  const resting = useMemo(() => {
    const day = todayKey();
    const today = restingLog.find(d => d.day === day)?.hr ?? null;
    const prior = restingLog.filter(d => d.day !== day).slice(-7);
    const priorAvg = prior.length ? mean(prior.map(d => d.hr)) : null;
    return { today, priorAvg, days: prior.length };
  }, [restingLog]);

  const pinBaseline = () => {
    if (stats.settled30 === null) return;
    const next: StoredBaseline = {
      meanHr: Math.round(stats.settled30 * 10) / 10,
      sdHr: Math.round(stats.settled30Sd * 10) / 10,
      beats: stats.settled30Beats,
      at: Date.now()
    };
    setBaseline(next);
    writeJson(BASELINE_KEY, next);
  };

  const clearBaseline = () => {
    setBaseline(null);
    writeJson(BASELINE_KEY, null);
  };

  const toggleFreeze = () => setFrozenRr(f => (f ? null : [...rrIntervals]));

  /* ---------------- Canvas: tachogram ---------------- */

  const plain = globalLens === 'INTUITIVE';
  const dataRef = useRef({ stats, isDarkMode, baseline, view, hoverFrac, copy, plain });
  dataRef.current = { stats, isDarkMode, baseline, view, hoverFrac, copy, plain };
  // Eased y-range (persists between ondemand draws so the axis never snaps)
  const rangeRef = useRef<{ lo: number; hi: number; view: PlotView } | null>(null);

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { stats: s, isDarkMode: dark, baseline: base, view: v, hoverFrac: hf } = dataRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 38;
    const padR = 40;
    const padT = 10;
    const padB = 18;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);
    const grid = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.07)';
    const tickText = dark ? '#64748b' : '#64748b';

    const beats = s.win;
    if (beats.length < 2) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(dataRef.current.plain ? 'Waiting for your heartbeat…' : 'Awaiting beat-to-beat RR stream...', width / 2, height / 2 + 4);
      return;
    }

    const valOf = (b: PulseBeat) => (v === 'HR' ? b.hr : b.rr);
    const clean = beats.filter(b => !b.ectopic).map(valOf);
    const ref = clean.length ? clean : beats.map(valOf);
    let tLo = Math.min(...ref);
    let tHi = Math.max(...ref);
    if (base && v === 'HR') {
      tLo = Math.min(tLo, base.meanHr - base.sdHr);
      tHi = Math.max(tHi, base.meanHr + base.sdHr);
    }
    const step = v === 'HR' ? 5 : 50;
    const minSpan = v === 'HR' ? 10 : 100;
    tLo = Math.floor((tLo - step * 0.4) / step) * step;
    tHi = Math.ceil((tHi + step * 0.4) / step) * step;
    if (tHi - tLo < minSpan) {
      const mid = (tHi + tLo) / 2;
      tLo = Math.floor((mid - minSpan / 2) / step) * step;
      tHi = tLo + minSpan;
    }

    // Expand outward at once (so data never clips), shrink slowly (calm axis)
    let r = rangeRef.current;
    if (!r || r.view !== v) r = { lo: tLo, hi: tHi, view: v };
    else {
      r = {
        lo: tLo < r.lo ? tLo : r.lo + (tLo - r.lo) * 0.15,
        hi: tHi > r.hi ? tHi : r.hi + (tHi - r.hi) * 0.15,
        view: v
      };
    }
    rangeRef.current = r;
    const lo = r.lo;
    const hi = r.hi;
    const span = Math.max(1e-6, hi - lo);

    const tMin = beats[0].t;
    const tSpan = Math.max(1, -tMin);
    const mapX = (t: number) => padL + ((t - tMin) / tSpan) * plotW;
    const mapY = (val: number) => padT + plotH - ((val - lo) / span) * plotH;

    // Horizontal grid + dual axis labels
    ctx.font = '9px monospace';
    ctx.lineWidth = 1;
    const yTicks = 4;
    for (let i = 0; i <= yTicks; i++) {
      const val = lo + (span * i) / yTicks;
      const y = mapY(val);
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillStyle = v === 'HR' ? '#fb7185' : '#22d3ee';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(val)}`, padL - 4, y + 3);
      ctx.fillStyle = v === 'HR' ? '#22d3ee' : '#fb7185';
      ctx.textAlign = 'left';
      ctx.fillText(`${Math.round(60000 / Math.max(1, val))}`, padL + plotW + 4, y + 3);
    }
    ctx.fillStyle = tickText;
    ctx.textAlign = 'right';
    ctx.fillText(v === 'HR' ? (dataRef.current.plain ? 'beats/min' : 'bpm') : 'ms', padL - 4, padT + plotH + 13);
    ctx.textAlign = 'left';
    ctx.fillText(v === 'HR' ? 'ms' : dataRef.current.plain ? 'beats/min' : 'bpm', padL + plotW + 4, padT + plotH + 13);

    // Time ticks (seconds before now)
    const tickStep = tSpan > 90 ? 30 : tSpan > 40 ? 10 : 5;
    ctx.textAlign = 'center';
    for (let t = 0; t >= tMin; t -= tickStep) {
      const x = mapX(t);
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.fillStyle = tickText;
      ctx.fillText(t === 0 ? 'now' : dataRef.current.plain ? `${-t}s ago` : `${t}s`, x, padT + plotH + 13);
    }

    // Baseline ±1σ band
    if (base && v === 'HR') {
      const yTop = mapY(base.meanHr + base.sdHr);
      const yBot = mapY(base.meanHr - base.sdHr);
      ctx.fillStyle = dark ? 'rgba(251, 191, 36, 0.08)' : 'rgba(217, 119, 6, 0.08)';
      ctx.fillRect(padL, yTop, plotW, Math.max(1, yBot - yTop));
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.55)' : 'rgba(217, 119, 6, 0.6)';
      ctx.beginPath();
      const by = mapY(base.meanHr);
      ctx.moveTo(padL, by);
      ctx.lineTo(padL + plotW, by);
      ctx.stroke();
      ctx.restore();
    }

    // Clean-beat curve (gaps bridged over ectopics)
    const cleanBeats = beats.filter(b => !b.ectopic);
    const color = v === 'HR' ? '#f43f5e' : '#22d3ee';
    if (cleanBeats.length >= 2) {
      const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      grad.addColorStop(0, v === 'HR' ? 'rgba(244, 63, 94, 0.22)' : 'rgba(34, 211, 238, 0.2)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.beginPath();
      cleanBeats.forEach((b, i) => {
        const x = mapX(b.t);
        const y = mapY(valOf(b));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineTo(mapX(cleanBeats[cleanBeats.length - 1].t), padT + plotH);
      ctx.lineTo(mapX(cleanBeats[0].t), padT + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      cleanBeats.forEach((b, i) => {
        const x = mapX(b.t);
        const y = mapY(valOf(b));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.75;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    // Ectopic / artifact beats as hollow markers (clamped into view)
    ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 1.25;
    beats.forEach(b => {
      if (!b.ectopic) return;
      const y = Math.min(padT + plotH, Math.max(padT, mapY(valOf(b))));
      ctx.beginPath();
      ctx.arc(mapX(b.t), y, 3, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Leading clean beat
    if (cleanBeats.length) {
      const lb = cleanBeats[cleanBeats.length - 1];
      ctx.beginPath();
      ctx.arc(mapX(lb.t), mapY(valOf(lb)), 3, 0, Math.PI * 2);
      ctx.fillStyle = v === 'HR' ? '#fb7185' : '#67e8f9';
      ctx.fill();
    }

    // Hover scrub readout
    if (hf !== null) {
      const tHover = tMin + hf * tSpan;
      let nearest = beats[0];
      for (const b of beats) if (Math.abs(b.t - tHover) < Math.abs(nearest.t - tHover)) nearest = b;
      const x = mapX(nearest.t);
      ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      const label = dataRef.current.plain
        ? `${nearest.hr.toFixed(0)} beats/min · ${Math.round(nearest.rr)} ms gap${nearest.ectopic ? ' · glitch, skipped' : ''}`
        : `${nearest.hr.toFixed(1)} bpm · ${Math.round(nearest.rr)} ms · ${nearest.t.toFixed(1)}s${nearest.ectopic ? ' · flagged' : ''}`;
      ctx.font = '10px monospace';
      const tw = ctx.measureText(label).width + 10;
      const bx = Math.min(padL + plotW - tw, Math.max(padL, x - tw / 2));
      ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
      ctx.fillRect(bx, padT + 2, tw, 15);
      ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + 5, padT + 13);
    }
  };

  /* ---------------- Canvas: successive differences ---------------- */

  const handleDrawDiffs = ({ ctx, width, height }: CanvasDrawContext) => {
    const { stats: s, isDarkMode: dark } = dataRef.current;
    ctx.clearRect(0, 0, width, height);
    const d = s.diffs;
    if (d.length < 2) return;
    const maxAbs = Math.max(20, ...d.map(Math.abs));
    const mid = height / 2;
    const barW = width / d.length;
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.15)' : 'rgba(15, 23, 42, 0.1)';
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(width, mid);
    ctx.stroke();
    d.forEach((v, i) => {
      const h = (Math.abs(v) / maxAbs) * (mid - 2);
      ctx.fillStyle = v >= 0 ? 'rgba(34, 211, 238, 0.55)' : 'rgba(167, 139, 250, 0.55)';
      ctx.fillRect(i * barW + barW * 0.15, v >= 0 ? mid - h : mid, Math.max(1, barW * 0.7), h);
    });
  };

  const onPlotMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 38;
    const padR = 40;
    const frac = (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR);
    setHoverFrac(Math.min(1, Math.max(0, frac)));
  };

  /* ---------------- UI ---------------- */

  const btn = (active: boolean) =>
    `px-2 py-1 rounded-md text-[11px] font-mono transition-colors ${
      active
        ? isDarkMode
          ? 'bg-slate-700 text-slate-100'
          : 'bg-white text-slate-900 shadow-sm'
        : 'text-slate-400 hover:text-slate-200'
    }`;
  const groupCls = `inline-flex items-center gap-0.5 p-0.5 rounded-lg border ${
    isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
  }`;

  const deltaText =
    delta === null
      ? null
      : `${delta > 0 ? '+' : ''}${delta.toFixed(0)} ${copy.vsBase}`;
  const deltaWithinBand = delta !== null && baseline ? Math.abs(delta) <= Math.max(1, baseline.sdHr) : false;

  const coachingCue = (() => {
    if (bpm <= 0 && stats.clean.length === 0) {
      return 'Connect a Polar H10 strap or run Demo mode to stream beat-to-beat heart rate cadence.';
    }
    const hr = Math.round(bpm > 0 ? bpm : liveHr);
    const rsa = stats.rsa;
    if (globalLens === 'INTUITIVE') {
      if (rsa >= 6) return `About ${hr} beats a minute, and it rises and falls nicely with your breath. That gentle wave is a sign your body is at ease.`;
      if (rsa >= 3) return `About ${hr} beats a minute. Try slower, longer exhales and watch the line start to swing more with each breath.`;
      return `About ${hr} beats a minute and fairly steady. Slow, relaxed breathing usually brings out a soft rise-and-fall pattern.`;
    }
    if (globalLens === 'FRONTIER') {
      return `Carrier rate ${hr} BPM (${(hr / 60).toFixed(2)} Hz) with ${rsa.toFixed(1)} BPM respiratory modulation depth across ${stats.clean.length} coherent cycles.`;
    }
    return `HR ${hr} BPM, mean RR ${Math.round(60000 / Math.max(1, liveHr))} ms, RSA ${rsa.toFixed(1)} BPM, RMSSD ${Math.round(stats.rmssd)} ms over ${stats.win.length} beats (${Math.round(stats.cleanPct)}% NN).`;
  })();

  const restingSub =
    resting.priorAvg !== null && resting.today !== null
      ? `${resting.today - resting.priorAvg > 0 ? '+' : ''}${(resting.today - resting.priorAvg).toFixed(1)} vs ${resting.days}-day avg`
      : resting.priorAvg !== null
      ? `${resting.days}-day avg ${resting.priorAvg.toFixed(1)}`
      : plain ? 'Appears after 30 calm seconds' : 'Builds after 30 s of clean beats';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Your Pulse, Beat by Beat' : 'Instantaneous Pulse & Tachogram'}
      subtitle={plain ? 'How your heart rate rises and falls with each breath' : 'Beat-to-Beat Rate & RR Cadence'}
      icon={<Heart className="w-4 h-4 text-rose-500" />}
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
          value={bpm > 0 ? Math.round(bpm) : '--'}
          unit={plain ? 'beats/min' : 'BPM'}
          accentColor="#fb7185"
        />
      }
      coachingPrefix={globalLens === 'INTUITIVE' ? 'Your Pulse' : globalLens === 'FRONTIER' ? 'SA Carrier' : 'RR Tachogram'}
      coachingAccentColor="#fb7185"
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        {/* Primary Hero Row */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-medium text-slate-400 tracking-wide">{copy.heroLabel}</div>
            <div className="flex items-baseline mt-1 flex-wrap">
              <span
                className={`text-5xl font-mono font-semibold tabular-nums tracking-tight ${
                  isDarkMode ? 'text-slate-100' : 'text-slate-900'
                }`}
              >
                {bpm > 0 ? Math.round(bpm) : '--'}
              </span>
              <span className="text-sm font-mono text-rose-500 ml-2">{plain ? 'beats a minute' : 'BPM'}</span>
              {deltaText && (
                <span
                  className={`ml-3 text-xs font-mono tabular-nums ${
                    deltaWithinBand ? 'text-slate-400' : (delta ?? 0) < 0 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                  title={baseline ? (plain ? `Your normal: about ${Math.round(baseline.meanHr)} beats a minute` : `Baseline ${baseline.meanHr} ± ${baseline.sdHr} BPM (${baseline.beats} beats)`) : undefined}
                >
                  {deltaText}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={pinBaseline}
              disabled={stats.settled30 === null || frozenRr !== null}
              title={plain ? 'Saves your average from the last 30 seconds as your normal' : 'Pins the average of your last 30 seconds of clean beats'}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-cyan-500/60'
                  : 'bg-slate-100 border-slate-300 text-slate-800 hover:border-cyan-600'
              }`}
            >
              {plain
                ? baseline
                  ? `Your normal: ${baseline.meanHr.toFixed(0)}`
                  : stats.settled30 === null
                  ? 'Settling (30 s)…'
                  : 'Save as my normal'
                : baseline
                ? `Base ${baseline.meanHr.toFixed(0)} ± ${baseline.sdHr.toFixed(0)}`
                : stats.settled30 === null
                ? 'Settling (30 s)…'
                : 'Pin 30 s Baseline'}
            </button>
            {baseline && (
              <button
                type="button"
                onClick={clearBaseline}
                className="p-1.5 rounded-lg border border-slate-700/70 text-slate-400 hover:text-slate-200 transition-colors"
                title={plain ? 'Forget my normal' : 'Clear Baseline'}
                aria-label={plain ? 'Forget my normal' : 'Clear baseline'}
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Plot controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className={groupCls} role="group" aria-label="Plot value">
              <button type="button" className={btn(view === 'HR')} onClick={() => setView('HR')}>{plain ? 'Heart rate' : 'HR'}</button>
              <button type="button" className={btn(view === 'RR')} onClick={() => setView('RR')}>{plain ? 'Gap between beats' : 'RR'}</button>
            </div>
            <div className={groupCls} role="group" aria-label="Beat window">
              {WINDOW_OPTIONS.map(w => (
                <button key={w} type="button" className={btn(windowBeats === w)} onClick={() => setWindowBeats(w)}>
                  {w}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={toggleFreeze}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors ${
                frozenRr
                  ? 'border-amber-500/60 text-amber-300 bg-amber-500/10'
                  : isDarkMode
                  ? 'border-slate-800 text-slate-300 hover:border-slate-600'
                  : 'border-slate-300 text-slate-700 hover:border-slate-400'
              }`}
              aria-pressed={frozenRr !== null}
            >
              {frozenRr ? <Play size={11} /> : <Pause size={11} />}
              {frozenRr ? 'Resume' : plain ? 'Pause' : 'Freeze'}
            </button>
          </div>
          <span
            className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-md border ${
              stats.cleanPct >= 95 || stats.win.length === 0
                ? 'border-slate-700/70 text-slate-400'
                : stats.cleanPct >= 85
                ? 'border-amber-500/40 text-amber-300'
                : 'border-rose-500/40 text-rose-300'
            }`}
            title={plain ? 'Glitchy beats that jump too far from their neighbours are skipped' : 'Beats deviating >20% from the local median are flagged and excluded from stats'}
          >
            {copy.clean} {stats.win.length ? `${Math.round(stats.cleanPct)}%` : '--'}
          </span>
        </div>

        {/* Tachogram */}
        <div
          className={`w-full h-40 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
          onMouseMove={onPlotMove}
          onMouseLeave={() => setHoverFrac(null)}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${allBeats.length}-${Math.round(stats.lastRr)}-${sourceRr.length}-${windowBeats}-${view}-${
              baseline?.at ?? 0
            }-${isDarkMode}-${plain}-${hoverFrac === null ? "x" : hoverFrac.toFixed(3)}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={`${windowBeats}-beat ${view === 'HR' ? 'heart rate' : 'RR interval'} tachogram`}
          />
        </div>

        {/* Successive differences */}
        <div>
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mb-1">
            <span>{globalLens === 'INTUITIVE' ? 'Beat-to-beat change' : 'ΔRR successive differences'}</span>
            <span>{stats.diffs.length ? (plain ? `biggest change ${Math.round(Math.max(...stats.diffs.map(Math.abs)))} ms` : `± ${Math.round(Math.max(...stats.diffs.map(Math.abs)))} ms peak`) : ''}</span>
          </div>
          <div
            className={`w-full h-10 rounded-lg border overflow-hidden ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <CanvasStage
              mode="ondemand"
              redrawKey={`${stats.diffs.length}-${Math.round(stats.lastRr)}-${sourceRr.length}-${windowBeats}-${isDarkMode}`}
              onDraw={handleDrawDiffs}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Successive RR difference bars"
            />
          </div>
        </div>

        {/* Precision Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={copy.lastRr[0]}
            value={stats.lastRr > 0 ? Math.round(stats.lastRr) : '--'}
            unit="ms"
            sublabel={copy.lastRr[1]}
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.mean}
            value={stats.clean.length ? stats.meanHr.toFixed(1) : '--'}
            unit={plain ? 'beats/min' : 'BPM'}
            sublabel={stats.clean.length > 1 ? `${plain ? 'From' : 'Range'} ${Math.round(stats.minHr)}–${Math.round(stats.maxHr)}` : plain ? 'Collecting' : 'Buffering'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.rsa[0]}
            value={stats.rsa > 0 ? stats.rsa.toFixed(1) : '--'}
            unit={plain ? 'beats/min' : 'BPM'}
            sublabel={copy.rsa[1]}
            accentColor="#f43f5e"
            tooltip={plain ? 'How much your heart rate rises and falls with each breath, on average.' : 'Average heart-rate rise-and-fall between successive breath peaks and troughs (1 BPM hysteresis).'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.rmssd[0]}
            value={stats.rmssd > 0 ? Math.round(stats.rmssd) : '--'}
            unit="ms"
            sublabel={copy.rmssd[1]}
            accentColor="#a78bfa"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.resting}
            value={resting.today !== null ? resting.today.toFixed(1) : '--'}
            unit={plain ? 'beats/min' : 'BPM'}
            sublabel={restingSub}
            tooltip={plain ? 'Your calmest 30 seconds today. Kept on this device for 30 days.' : 'Lowest 30-second clean-beat average seen today, kept on this device for 30 days.'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={plain ? 'Showing' : 'Window'}
            value={stats.win.length ? Math.round(-(stats.win[0]?.t ?? 0)) : '--'}
            unit="s"
            sublabel={`${stats.win.length} beats${frozenRr ? (plain ? ' · paused' : ' · frozen') : ''}`}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Empirical Sinoatrial Tachogram"
          classicalBody="Instantaneous heart rate is the reciprocal of each R-to-R interval (60,000 / RR ms), plotted against real beat time. Beats deviating more than 20% from the local median are flagged as ectopic or artifact and excluded (NN series). Healthy resting physiology shows continuous rhythmic oscillation driven by vagal respiratory sinus arrhythmia rather than a flat metronomic pulse."
          classicalFormula="HR_i = 60,000 / RR_i   |   RMSSD = √mean(ΔNN²)   |   RSA = mean |peak − trough|"
          frontierTitle="Cardiac Pacemaker Carrier Frequency"
          frontierBody="In Oschman's bioelectromagnetic model, the sinoatrial cadence acts as the fundamental carrier frequency (~0.8–1.3 Hz) whose phase modulation encodes autonomic coherence across peripheral fascia and neural networks. The respiratory modulation depth is read here as the carrier's breath-locked swing."
          frontierCitation="Oschman & Oschman (2015) — Cardiac Electromechanical Carrier"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
