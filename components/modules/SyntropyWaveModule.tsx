import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Waves,
  BookmarkPlus,
  Download,
  Trash2,
  Pause,
  Play,
  ChevronDown,
  ChevronUp,
  X,
  FileJson
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import { SyntropyMetrics, ReadinessMetrics, TakensInfoFlowMetrics } from '../../types';

interface SyntropyWaveModuleProps {
  id: string;
  index: number;
  syntropy: SyntropyMetrics;
  readiness: ReadinessMetrics;
  takensInfoFlow?: TakensInfoFlowMetrics;
  alpha1: number;
  alpha2: number;
  sampEn: number;
  portaIndex: number;
  guzikIndex: number;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type Regime = SyntropyMetrics['regime'];

interface HorizonLogEntry {
  id: string;
  timestamp: number;
  syntropyIndex: number;
  netNegentropy: number;
  alpha1: number;
  alpha2: number;
  sampEn: number;
  regime: string;
  /** Seconds of telemetry averaged into this snapshot (0 = legacy single tick). */
  windowSec?: number;
  note?: string;
}

interface RawSample {
  t: number;
  syn: number;
  net: number;
  a1: number;
  a2: number;
  se: number;
}

interface TrendPoint {
  t: number;
  syn: number;
  net: number;
  regime: Regime;
}

const STORAGE_KEY = 'heart_syntropy_horizon_v1';
const MAX_SNAPSHOTS = 50;
const SMOOTH_TAU_SEC = 15; // EMA time constant for displayed values
const REGIME_HOLD_MS = 10_000; // a new regime must persist this long before the label changes
const SETTLE_WINDOW_MS = 15_000; // snapshot averaging window
const TREND_SAMPLE_MS = 2_000;
const TREND_MAX_POINTS = 900; // 30 min at 2 s
const TRAIL_MAX = 30;
const ALPHA2_MIN_BEATS = 150;
const BREATH_HZ = 0.1; // slow 10 s breathing cycle for the field

const REGIME_COLORS: Record<Regime, string> = {
  SYNTROPIC_ATTRACTOR: '#22d3ee',
  BALANCED: '#34d399',
  ENTROPIC_DISPERSION: '#fb7185',
  RIGID_LOCK: '#f59e0b',
  CALIBRATING: '#94a3b8'
};

const REGIME_LABELS: Record<ScienceLens, Record<Regime, string>> = {
  INTUITIVE: {
    SYNTROPIC_ATTRACTOR: 'Gathering into order',
    BALANCED: 'Balanced',
    ENTROPIC_DISPERSION: 'Scattered',
    RIGID_LOCK: 'Too rigid',
    CALIBRATING: 'Listening…'
  },
  CLASSICAL: {
    SYNTROPIC_ATTRACTOR: 'High complexity order',
    BALANCED: 'Balanced complexity',
    ENTROPIC_DISPERSION: 'High dispersion',
    RIGID_LOCK: 'Low-variability lock',
    CALIBRATING: 'Calibrating'
  },
  FRONTIER: {
    SYNTROPIC_ATTRACTOR: 'Syntropic attractor',
    BALANCED: 'Balanced',
    ENTROPIC_DISPERSION: 'Entropic dispersion',
    RIGID_LOCK: 'Rigid lock',
    CALIBRATING: 'Calibrating'
  }
};

const LABELS: Record<ScienceLens, {
  syn: string; synSub: string; net: string; netSub: string; mi: string; miSub: string;
  se: string; a1: string; a2: string; conv: string; div: string; asym: string;
}> = {
  INTUITIVE: {
    syn: 'Order Score', synSub: 'how organized your rhythm is',
    net: 'Order vs. Noise', netSub: 'above 0 = more order',
    mi: 'Predictability', miSub: 'beat-to-beat',
    se: 'Randomness', a1: 'Short-term Pattern', a2: 'Long-term Pattern',
    conv: 'ORDER', div: 'NOISE', asym: 'SPEED-UP vs SLOW-DOWN'
  },
  CLASSICAL: {
    syn: 'Composite Index', synSub: 'complexity composite',
    net: 'Net Balance', netSub: 'Conv − Diverg',
    mi: 'Lag-1 Mutual Info', miSub: 'Gaussian, nats',
    se: 'Sample Entropy', a1: 'DFA α1 (Short)', a2: 'DFA α2 (Long)',
    conv: 'ORDER TERM', div: 'DISPERSION TERM', asym: 'TIME IRREVERSIBILITY'
  },
  FRONTIER: {
    syn: 'Syntropy Index', synSub: 'converging-wave dominance',
    net: 'Net Negentropy', netSub: 'Conv − Diverg',
    mi: 'Anticipatory MI', miSub: 'lag-1, nats',
    se: 'Sample Entropy', a1: 'DFA α1 (Short)', a2: 'DFA α2 (Horizon)',
    conv: 'CONVERGING (SYNTROPY)', div: 'DIVERGING (ENTROPY)', asym: 'TIME ASYMMETRY'
  }
};

function loadSavedSnapshots(): HorizonLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_SNAPSHOTS) : [];
  } catch {
    return [];
  }
}

function persistSnapshots(list: HorizonLogEntry[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function downloadBlob(content: string, type: string, filename: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const csvEscape = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export const SyntropyWaveModule: React.FC<SyntropyWaveModuleProps> = ({
  id,
  index,
  syntropy,
  readiness,
  takensInfoFlow,
  alpha1,
  alpha2,
  sampEn,
  portaIndex,
  guzikIndex,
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
  const L = LABELS[globalLens] ?? LABELS.CLASSICAL;
  const plain = globalLens === 'INTUITIVE';
  const regimeLabels = REGIME_LABELS[globalLens] ?? REGIME_LABELS.CLASSICAL;

  const [snapshots, setSnapshots] = useState<HorizonLogEntry[]>(() => loadSavedSnapshots());
  const [isStill, setIsStill] = useState(false);
  const [settledCapture, setSettledCapture] = useState(true);
  const [noteDraft, setNoteDraft] = useState('');
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  // ---- Smoothed telemetry (EMA) + regime hysteresis, kept in refs so the canvas reads them per frame ----
  const smoothRef = useRef({
    syn: 0, net: 0, conv: 0, ret: 0, porta: 50, guzik: 50, mi: 0, init: false, lastT: 0
  });
  const regimeRef = useRef<{ stable: Regime; candidate: Regime; since: number }>({
    stable: 'CALIBRATING', candidate: 'CALIBRATING', since: 0
  });
  const rawRef = useRef<RawSample[]>([]);
  const trendRef = useRef<TrendPoint[]>([]);
  const trailRef = useRef<{ x: number; y: number }[]>([]);
  const lastTrendRef = useRef(0);

  // Display state refreshed at most once per second so numbers never flicker.
  const [display, setDisplay] = useState({ syn: 0, net: 0, mi: 0, regime: 'CALIBRATING' as Regime });
  const [trendVersion, setTrendVersion] = useState(0);

  useEffect(() => {
    if (!isPowered) return;
    const now = Date.now();
    const s = smoothRef.current;
    const p = portaIndex || 50;
    const g = guzikIndex || 50;
    if (syntropy.regime === 'CALIBRATING') {
      s.init = false;
    } else if (!s.init) {
      Object.assign(s, {
        syn: syntropy.syntropyIndex, net: syntropy.netNegentropy, conv: syntropy.convergingGain,
        ret: syntropy.retardedDivergence, porta: p, guzik: g, mi: syntropy.predictiveMutualInfo,
        init: true, lastT: now
      });
    } else {
      const dt = Math.max(0, (now - s.lastT) / 1000);
      const k = 1 - Math.exp(-dt / SMOOTH_TAU_SEC);
      s.syn += (syntropy.syntropyIndex - s.syn) * k;
      s.net += (syntropy.netNegentropy - s.net) * k;
      s.conv += (syntropy.convergingGain - s.conv) * k;
      s.ret += (syntropy.retardedDivergence - s.ret) * k;
      s.porta += (p - s.porta) * k;
      s.guzik += (g - s.guzik) * k;
      s.mi += (syntropy.predictiveMutualInfo - s.mi) * k;
      s.lastT = now;
    }

    // Regime hysteresis
    const r = regimeRef.current;
    if (syntropy.regime === 'CALIBRATING') {
      r.stable = 'CALIBRATING';
      r.candidate = 'CALIBRATING';
      r.since = now;
    } else if (syntropy.regime !== r.candidate) {
      r.candidate = syntropy.regime;
      r.since = now;
      if (r.stable === 'CALIBRATING') r.stable = syntropy.regime;
    } else if (r.candidate !== r.stable && now - r.since >= REGIME_HOLD_MS) {
      r.stable = r.candidate;
    }

    if (syntropy.regime !== 'CALIBRATING') {
      // Raw buffer for settled snapshots
      rawRef.current.push({
        t: now, syn: syntropy.syntropyIndex, net: syntropy.netNegentropy,
        a1: alpha1 || 0, a2: alpha2 || 0, se: sampEn || 0
      });
      const cutoff = now - SETTLE_WINDOW_MS;
      while (rawRef.current.length && rawRef.current[0].t < cutoff) rawRef.current.shift();

      // Trend + compass trail sampled every 2 s
      if (now - lastTrendRef.current >= TREND_SAMPLE_MS) {
        lastTrendRef.current = now;
        trendRef.current.push({ t: now, syn: s.syn, net: s.net, regime: r.stable });
        if (trendRef.current.length > TREND_MAX_POINTS) trendRef.current.shift();
        trailRef.current.push({ x: s.porta, y: s.guzik });
        if (trailRef.current.length > TRAIL_MAX) trailRef.current.shift();
        setTrendVersion(v => v + 1);
      }
    }
  }, [syntropy, portaIndex, guzikIndex, alpha1, alpha2, sampEn, isPowered]);

  useEffect(() => {
    if (!isPowered || isMinimized) return;
    const tick = () => {
      const s = smoothRef.current;
      setDisplay(prev => {
        const next = {
          syn: Number(s.syn.toFixed(0)),
          net: Number(s.net.toFixed(0)),
          mi: Number(s.mi.toFixed(2)),
          regime: regimeRef.current.stable
        };
        return prev.syn === next.syn && prev.net === next.net && prev.mi === next.mi && prev.regime === next.regime
          ? prev
          : next;
      });
    };
    tick();
    const h = window.setInterval(tick, 1000);
    return () => window.clearInterval(h);
  }, [isPowered, isMinimized]);

  const regimeColor = REGIME_COLORS[display.regime] ?? '#94a3b8';
  const beatCount = syntropy.beatCount ?? 0;
  const warmingUp = syntropy.regime === 'CALIBRATING' || beatCount < ALPHA2_MIN_BEATS;
  const ready = syntropy.inputsReady;

  // ---- Snapshots ----
  const saveSnapshot = () => {
    if (syntropy.regime === 'CALIBRATING') return;
    let syn = syntropy.syntropyIndex;
    let net = syntropy.netNegentropy;
    let a1 = alpha1 || 0;
    let a2 = alpha2 || 0;
    let se = sampEn || 0;
    let windowSec = 0;
    const buf = rawRef.current;
    if (settledCapture && buf.length > 1) {
      const n = buf.length;
      syn = buf.reduce((a, b) => a + b.syn, 0) / n;
      net = buf.reduce((a, b) => a + b.net, 0) / n;
      a1 = buf.reduce((a, b) => a + b.a1, 0) / n;
      a2 = buf.reduce((a, b) => a + b.a2, 0) / n;
      se = buf.reduce((a, b) => a + b.se, 0) / n;
      windowSec = Math.round((buf[n - 1].t - buf[0].t) / 1000);
    }
    const entry: HorizonLogEntry = {
      id: `${Date.now()}`,
      timestamp: Date.now(),
      syntropyIndex: Number(syn.toFixed(1)),
      netNegentropy: Number(net.toFixed(1)),
      alpha1: Number(a1.toFixed(2)),
      alpha2: Number(a2.toFixed(2)),
      sampEn: Number(se.toFixed(2)),
      regime: regimeRef.current.stable,
      windowSec,
      note: noteDraft.trim() || undefined
    };
    const next = [entry, ...snapshots].slice(0, MAX_SNAPSHOTS);
    setSnapshots(next);
    persistSnapshots(next);
    setNoteDraft('');
  };

  const deleteSnapshot = (sid: string) => {
    const next = snapshots.filter(s => s.id !== sid);
    setSnapshots(next);
    persistSnapshots(next);
  };

  const clearSnapshots = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    setSnapshots([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (!confirmClear) return;
    const h = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(h);
  }, [confirmClear]);

  const stamp = () => new Date().toISOString().slice(0, 10);

  const exportSnapshotsCsv = () => {
    if (!snapshots.length) return;
    const header = 'timestamp,syntropyIndex,netNegentropy,alpha1,alpha2,sampEn,regime,windowSec,note';
    const rows = snapshots.map(s =>
      [
        new Date(s.timestamp).toISOString(), s.syntropyIndex, s.netNegentropy, s.alpha1, s.alpha2,
        s.sampEn, s.regime, s.windowSec ?? 0, csvEscape(s.note ?? '')
      ].join(',')
    );
    downloadBlob([header, ...rows].join('\n'), 'text/csv', `syntropy-horizon-${stamp()}.csv`);
  };

  const exportSnapshotsJson = () => {
    if (!snapshots.length) return;
    downloadBlob(JSON.stringify(snapshots, null, 2), 'application/json', `syntropy-horizon-${stamp()}.json`);
  };

  // ---- Calm interference field + time-asymmetry compass ----
  const drawInterference = useCallback(
    ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = isDarkMode ? '#070a10' : '#0f172a';
      ctx.fillRect(0, 0, width, height);

      const s = smoothRef.current;
      const calibrating = !s.init;
      const t = isStill ? 0 : elapsed;
      const breath = Math.sin(2 * Math.PI * BREATH_HZ * t); // -1..1, 10 s cycle

      const fieldW = width * 0.68;
      const cx = fieldW * 0.5;
      const cy = height * 0.5;
      const maxR = Math.min(fieldW, height) * 0.44;

      const convNorm = calibrating ? 0.1 : Math.max(0.08, s.conv / 100);
      const retNorm = calibrating ? 0.1 : Math.max(0.08, s.ret / 100);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(16, cy);
      ctx.lineTo(fieldW - 16, cy);
      ctx.moveTo(cx, 16);
      ctx.lineTo(cx, height - 16);
      ctx.stroke();

      // Entropic (diverging) rings: fixed radii, slow outward drift (one ring spacing every ~40 s)
      const retRings = 5;
      const drift = (t * 0.025) % 1;
      for (let i = 0; i < retRings; i++) {
        const p = (i + drift) / retRings;
        const r = (0.25 + p * 0.75) * maxR * (1 + 0.02 * breath);
        const alpha = (1 - p) * (0.08 + retNorm * 0.3);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(251, 113, 133, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([2 + retNorm * 6, 4 + retNorm * 8]);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Syntropic (converging) rings: gather gently toward center as the field breathes in
      const convRings = 5;
      for (let i = 0; i < convRings; i++) {
        const base = (i + 1) / (convRings + 1);
        const r = Math.max(4, base * maxR * (1 - 0.05 * breath * convNorm));
        const alpha = (0.08 + convNorm * 0.42) * (1 - base * 0.5);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(34, 211, 238, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.2 + convNorm * 0.8;
        ctx.stroke();
      }

      // Core
      const coreR = (8 + convNorm * 14) * (1 + 0.06 * breath);
      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, coreR * 2.2);
      grad.addColorStop(0, `rgba(34, 211, 238, ${(0.4 + convNorm * 0.5).toFixed(3)})`);
      grad.addColorStop(0.5, 'rgba(34, 211, 238, 0.18)');
      grad.addColorStop(1, 'rgba(7, 10, 16, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      if (calibrating) {
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(plain ? 'Collecting heartbeats…' : 'Collecting beats…', 14, 18);
      } else {
        ctx.fillStyle = '#22d3ee';
        ctx.fillText(`← ${L.conv}: ${s.conv.toFixed(0)}%`, 14, 18);
        ctx.fillStyle = '#fb7185';
        ctx.fillText(`→ ${L.div}: ${s.ret.toFixed(0)}%`, 14, 33);
      }

      // Right panel: compass with fading trail
      const sepX = fieldW;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.beginPath();
      ctx.moveTo(sepX, 14);
      ctx.lineTo(sepX, height - 14);
      ctx.stroke();

      const rightCx = sepX + (width - sepX) * 0.5;
      const rightCy = height * 0.5;
      const compassR = Math.min((width - sepX) * 0.36, height * 0.34);

      ctx.beginPath();
      ctx.arc(rightCx, rightCy, compassR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(rightCx - compassR, rightCy);
      ctx.lineTo(rightCx + compassR, rightCy);
      ctx.moveTo(rightCx, rightCy - compassR);
      ctx.lineTo(rightCx, rightCy + compassR);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.stroke();

      const toXY = (porta: number, guzik: number) => {
        const dx = Math.max(-1, Math.min(1, (porta - 50) / 18));
        const dy = Math.max(-1, Math.min(1, (guzik - 50) / 18));
        return { x: rightCx + dx * compassR * 0.85, y: rightCy - dy * compassR * 0.85 };
      };

      const trail = trailRef.current;
      for (let i = 0; i < trail.length; i++) {
        const q = toXY(trail[i].x, trail[i].y);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.05 + (i / trail.length) * 0.35).toFixed(3)})`;
        ctx.fill();
      }

      const pt = toXY(s.porta, s.guzik);
      ctx.beginPath();
      ctx.moveTo(rightCx, rightCy);
      ctx.lineTo(pt.x, pt.y);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fill();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(L.asym, rightCx, 18);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(plain ? `speeding up vs slowing down: ${s.porta.toFixed(0)}%` : `P ${s.porta.toFixed(1)}% · G ${s.guzik.toFixed(1)}%`, rightCx, height - 14);
    },
    [isDarkMode, isStill, L, plain]
  );

  // ---- Session trend strip (on-demand redraw every 2 s sample) ----
  const drawTrend = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = isDarkMode ? '#070a10' : '#0f172a';
      ctx.fillRect(0, 0, width, height);

      const pts = trendRef.current;
      const padL = 30;
      const padR = 30;
      const padT = 10;
      const padB = 16;
      const w = width - padL - padR;
      const h = height - padT - padB;

      ctx.font = '9px monospace';
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'right';
      ctx.fillText('100', padL - 4, padT + 6);
      ctx.fillText('0', padL - 4, padT + h);
      ctx.textAlign = 'left';
      ctx.fillText('+100', width - padR + 3, padT + 6);
      ctx.fillText('−100', width - padR + 3, padT + h);

      if (pts.length < 2) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px monospace';
        ctx.fillText(plain ? 'Your trend appears in a few seconds' : 'Session trend appears after a few seconds of data', width / 2, height / 2);
        return;
      }

      const t0 = pts[0].t;
      const t1 = Math.max(pts[pts.length - 1].t, t0 + 60_000);
      const xOf = (t: number) => padL + ((t - t0) / (t1 - t0)) * w;

      // Regime bands
      for (let i = 0; i < pts.length - 1; i++) {
        ctx.fillStyle = `${REGIME_COLORS[pts[i].regime]}14`;
        ctx.fillRect(xOf(pts[i].t), padT, xOf(pts[i + 1].t) - xOf(pts[i].t) + 0.5, h);
      }

      // Zero line for net negentropy
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.15)';
      ctx.beginPath();
      ctx.moveTo(padL, padT + h / 2);
      ctx.lineTo(padL + w, padT + h / 2);
      ctx.stroke();

      const line = (getY: (p: TrendPoint) => number, color: string, lw: number) => {
        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = xOf(p.t);
          const y = getY(p);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = color;
        ctx.lineWidth = lw;
        ctx.stroke();
      };
      line(p => padT + h * (1 - (p.net + 100) / 200), 'rgba(251, 191, 36, 0.7)', 1);
      line(p => padT + h * (1 - p.syn / 100), '#22d3ee', 1.6);

      // Snapshot markers within this session
      snapshots.forEach(sn => {
        if (sn.timestamp < t0) return;
        const x = xOf(sn.timestamp);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.5)';
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + h);
        ctx.stroke();
        ctx.setLineDash([]);
      });

      const mins = Math.round((t1 - t0) / 60000);
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'left';
      ctx.fillText(`${mins} min`, padL, height - 4);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#22d3ee';
      ctx.fillText(L.syn, padL + w, height - 4);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
      ctx.fillText(`${L.net}  ·`, padL + w - ctx.measureText(L.syn).width - 6, height - 4);
    },
    [isDarkMode, snapshots, L, plain]
  );

  const fmtNet = (v: number) => `${v >= 0 ? '+' : ''}${v}`;
  const notReady = (flag: boolean | undefined) => ready !== undefined && !flag;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Order vs. Disorder in Your Heartbeat' : 'Syntropy Dual-Wave & Complexity Engine'}
      subtitle={plain ? 'Is your rhythm healthily organized, too rigid or too random?' : 'Fantappiè Converging vs. Entropic Waves · DFA α1/α2 · Time Irreversibility'}
      icon={<Waves size={16} />}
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
      isDarkMode={isDarkMode}
      headerContent={
        <div className="flex items-center gap-3 text-[11px] font-mono">
          {warmingUp && (
            <span className="text-slate-400" title={plain ? 'Needs about 150 heartbeats for the full picture' : 'Long-range DFA α2 needs 150 beats'}>
              {plain ? 'Getting ready' : 'Warming up'} {Math.min(beatCount, ALPHA2_MIN_BEATS)}/{ALPHA2_MIN_BEATS}
            </span>
          )}
          {display.regime !== 'CALIBRATING' && (
            <>
              <span className="text-slate-400">
                {globalLens === 'INTUITIVE' ? 'Balance' : 'Net'}{' '}
                <strong className="tabular-nums" style={{ color: regimeColor }}>{fmtNet(display.net)}</strong>
              </span>
              <span className="text-slate-600">·</span>
              <span style={{ color: regimeColor }} className="font-semibold transition-colors duration-1000">
                {regimeLabels[display.regime]}
              </span>
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="relative w-full h-64 rounded-xl overflow-hidden border border-slate-800/80">
          <CanvasStage
            onDraw={drawInterference}
            mode={isStill ? 'ondemand' : 'continuous'}
            redrawKey={isStill ? trendVersion : undefined}
            maxFps={20}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Syntropy converging wave versus entropy diverging wave interference field"
          />
          <button
            type="button"
            onClick={() => setIsStill(v => !v)}
            className="absolute bottom-2 left-2 flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-white text-[10px] font-mono"
            title={isStill ? 'Resume slow motion' : plain ? 'Hold the picture still (updates every 2 s)' : 'Freeze the field (updates every 2 s)'}
            aria-pressed={isStill}
          >
            {isStill ? <Play size={11} /> : <Pause size={11} />}
            <span>{isStill ? 'Motion' : 'Still'}</span>
          </button>
        </div>

        <div className="w-full h-28 rounded-xl overflow-hidden border border-slate-800/80">
          <CanvasStage
            onDraw={drawTrend}
            mode="ondemand"
            redrawKey={`${trendVersion}-${snapshots.length}-${globalLens}`}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Session trend of syntropy index and net negentropy"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label={L.syn}
            value={display.regime === 'CALIBRATING' ? '--' : display.syn}
            unit="%"
            sublabel={L.synSub}
            provenance="EXPLORATORY"
            accentColor={regimeColor}
            tooltip={plain ? 'Averaged over about 15 seconds' : 'Smoothed over ~15 s'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.net}
            value={display.regime === 'CALIBRATING' ? '--' : fmtNet(display.net)}
            unit={plain ? '' : 'Δ'}
            sublabel={L.netSub}
            provenance="EXPLORATORY"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.mi}
            value={display.regime === 'CALIBRATING' ? '--' : display.mi.toFixed(2)}
            unit={globalLens === 'INTUITIVE' ? '' : 'nats'}
            sublabel={
              syntropy.surrogateCount && syntropy.surrogateCount > 0
                ? `${L.miSub} · z ${syntropy.miZScore !== undefined && syntropy.miZScore >= 0 ? '+' : ''}${(syntropy.miZScore ?? 0).toFixed(1)}`
                : L.miSub
            }
            provenance="MEASURED"
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.se}
            value={notReady(ready?.sampEn) || !(sampEn > 0) ? '--' : sampEn.toFixed(2)}
            unit={globalLens === 'INTUITIVE' ? '' : 'nats'}
            sublabel={notReady(ready?.sampEn) ? 'needs 30 beats' : plain ? 'lower = more predictable' : `Dispersion ${syntropy.entropyDispersion.toFixed(0)}%`}
            provenance="MEASURED"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.a1}
            value={notReady(ready?.alpha1) || !(alpha1 > 0) ? '--' : alpha1.toFixed(2)}
            unit={globalLens === 'INTUITIVE' ? '' : 'slope'}
            sublabel={notReady(ready?.alpha1) ? 'needs 64 beats' : plain ? 'about 1 is healthy' : `Readiness ${readiness.readinessScore.toFixed(0)}%`}
            provenance="MEASURED"
            accentColor="#34d399"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.a2}
            value={notReady(ready?.alpha2) || !(alpha2 > 0) ? '--' : alpha2.toFixed(2)}
            unit={globalLens === 'INTUITIVE' ? '' : 'slope'}
            sublabel={notReady(ready?.alpha2) ? 'needs 150 beats' : plain ? 'longer-term pattern' : `Asym ${syntropy.timeAsymmetryBias.toFixed(1)}%`}
            provenance="MEASURED"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Surrogate Nonlinear Irreversibility Test + Directional Breath <-> Heart Coupling */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <MetricReadout
            label={plain ? 'Real Direction in Time?' : 'Surrogate Irreversibility'}
            value={
              !syntropy.surrogateCount
                ? '--'
                : plain
                  ? syntropy.asymSignificant
                    ? 'Yes (p<0.05)'
                    : 'Not clear'
                  : `${(syntropy.asymZScore ?? 0) >= 0 ? '+' : ''}${(syntropy.asymZScore ?? 0).toFixed(2)}σ`
            }
            sublabel={
              !syntropy.surrogateCount
                ? 'needs 32 beats (32× FT null)'
                : `p = ${(syntropy.asymPValue ?? 1).toFixed(3)} · ${
                    syntropy.asymSignificant ? 'nonlinear asymmetry confirmed' : 'within linear FT null'
                  }`
            }
            tooltip="Compares live Porta/Guzik time-asymmetry against 32 Theiler phase-randomized (FT) surrogates that preserve your exact linear power spectrum."
            provenance="MODEL"
            accentColor={syntropy.asymSignificant ? '#34d399' : '#94a3b8'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={plain ? 'Who Leads: Breath or Heart?' : 'Breath ↔ Heart Direction'}
            value={
              syntropy.breathHeartDirection === 'BREATH_TO_HEART'
                ? plain ? 'Breath → Heart' : 'BREATH → HEART'
                : syntropy.breathHeartDirection === 'HEART_TO_BREATH'
                  ? plain ? 'Heart → Breath' : 'HEART → BREATH'
                  : syntropy.breathHeartDirection === 'BALANCED'
                    ? plain ? 'Two-way balance' : 'BALANCED'
                    : '--'
            }
            sublabel={
              syntropy.breathHeartDirection && syntropy.breathHeartDirection !== 'CALIBRATING'
                ? plain
                  ? `Coupling strength ${syntropy.breathHeartStrength ?? 0}%`
                  : `Phase-slope strength ${syntropy.breathHeartStrength ?? 0}% (ACC/EDR × RR)`
                : 'needs 32 beats + respiration'
            }
            tooltip="Directional phase-slope coupling between Polar H10 respiratory wave (ACC/EDR) and beat-to-beat RR intervals."
            provenance="MEASURED"
            accentColor={
              syntropy.breathHeartDirection === 'BREATH_TO_HEART'
                ? '#22d3ee'
                : syntropy.breathHeartDirection === 'HEART_TO_BREATH'
                  ? '#f59e0b'
                  : '#34d399'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={plain ? 'Order Above Random' : 'Lag-1 MI vs Shuffles'}
            value={
              !syntropy.surrogateCount
                ? '--'
                : `${(syntropy.miZScore ?? 0) >= 0 ? '+' : ''}${(syntropy.miZScore ?? 0).toFixed(1)}σ`
            }
            sublabel={
              !syntropy.surrogateCount
                ? 'needs 32 beats (32× shuffled)'
                : (syntropy.miZScore ?? 0) >= 2
                  ? 'temporal order clears white-noise null'
                  : 'weak beat-to-beat temporal memory'
            }
            tooltip="Compares live lag-1 Gaussian mutual information against 32 Fisher-Yates shuffled RR surrogates."
            provenance="MODEL"
            accentColor={(syntropy.miZScore ?? 0) >= 2 ? '#22d3ee' : '#94a3b8'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* 3D Markov Net Information Flow (Creation vs Dissipation) */}
        {takensInfoFlow?.ready && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <MetricReadout
              label={plain ? 'Net Info Drift' : 'Markov Net Flow Δᵢ'}
              value={`${takensInfoFlow.netInfoFlow >= 0 ? '+' : ''}${takensInfoFlow.netInfoFlow.toFixed(2)}`}
              unit="bits"
              sublabel={takensInfoFlow.netInfoFlow >= 0 ? 'perturbation dominant' : 'relaxation dominant'}
              provenance="MODEL"
              accentColor={takensInfoFlow.netInfoFlow >= 0 ? '#fb7185' : '#2dd4bf'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={plain ? 'Perturbation (+Δᵢ)' : 'Info Creation (+Δᵢ)'}
              value={`+${takensInfoFlow.creationFlow.toFixed(2)}`}
              unit="bits"
              sublabel="active divergence"
              provenance="MODEL"
              accentColor="#fb7185"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={plain ? 'Settling (−Δᵢ)' : 'Info Dissipation (−Δᵢ)'}
              value={`−${takensInfoFlow.dissipationFlow.toFixed(2)}`}
              unit="bits"
              sublabel="return-to-attractor"
              provenance="MODEL"
              accentColor="#22d3ee"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={plain ? 'Manifold Spread' : 'Scaling Spread Δα'}
              value={takensInfoFlow.deltaAlpha.toFixed(2)}
              sublabel={`ᾱ ${takensInfoFlow.meanAlpha.toFixed(2)} · ${takensInfoFlow.occupiedCells} cells`}
              provenance="MODEL"
              accentColor="#a78bfa"
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Snapshot capture */}
        <div className="flex flex-col gap-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-mono text-slate-400">
              {plain ? 'Saved moments' : 'Horizon Snapshots'} ({snapshots.length} {plain ? 'on this device' : 'stored locally'})
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settledCapture}
                  onChange={e => setSettledCapture(e.target.checked)}
                  className="accent-cyan-500"
                />
                {plain ? 'Average the last 15 seconds' : '15 s average'}
              </label>
              <button
                type="button"
                onClick={saveSnapshot}
                disabled={syntropy.regime === 'CALIBRATING'}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-mono transition-colors"
              >
                <BookmarkPlus size={12} />
                <span>{plain ? 'Save this moment' : 'Record Snapshot'}</span>
              </button>
            </div>
          </div>
          <input
            type="text"
            value={noteDraft}
            onChange={e => setNoteDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') saveSnapshot();
            }}
            maxLength={120}
            placeholder={plain ? 'Add a note if you like (e.g. after breathing practice)' : 'Optional note for the next snapshot (e.g. after breathwork)'}
            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900/60 border border-slate-800 text-slate-200 placeholder:text-slate-600 text-[11px] font-mono focus:outline-none focus:border-cyan-500/50"
          />
        </div>

        {snapshots.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setLedgerOpen(v => !v)}
                className="flex items-center gap-1 text-[11px] font-mono text-slate-300 hover:text-white"
                aria-expanded={ledgerOpen}
              >
                {ledgerOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                {ledgerOpen ? (plain ? 'Show fewer' : 'Hide all snapshots') : plain ? `Show all ${snapshots.length} saved` : `Show all ${snapshots.length} snapshots`}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={exportSnapshotsCsv}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white text-[11px] font-mono transition-colors"
                >
                  <Download size={12} />
                  <span>{plain ? 'Spreadsheet' : 'CSV'}</span>
                </button>
                <button
                  type="button"
                  onClick={exportSnapshotsJson}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white text-[11px] font-mono transition-colors"
                >
                  <FileJson size={12} />
                  <span>{plain ? 'File' : 'JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={clearSnapshots}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors ${
                    confirmClear
                      ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-rose-400'
                  }`}
                  title="Clear all snapshots"
                >
                  <Trash2 size={12} />
                  {confirmClear && <span>Confirm clear all</span>}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              {(ledgerOpen ? snapshots : snapshots.slice(0, 3)).map(s => (
                <div
                  key={s.id}
                  className="px-3 py-2 rounded-lg bg-slate-900/60 border border-slate-800/80 flex items-center justify-between gap-3 text-[11px] font-mono"
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 font-semibold tabular-nums">
                      {plain ? `${L.syn} ${s.syntropyIndex}%` : `${L.syn} ${s.syntropyIndex}% · α1 ${s.alpha1} / α2 ${s.alpha2} · SampEn ${s.sampEn}`}
                    </div>
                    <div className="text-slate-500 text-[10px] truncate">
                      {new Date(s.timestamp).toLocaleString()} ·{' '}
                      {regimeLabels[s.regime as Regime] ?? s.regime.replace(/_/g, ' ')}
                      {s.windowSec ? ` · ${s.windowSec}s avg` : ''}
                      {s.note ? ` · ${s.note}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-cyan-400 tabular-nums">{fmtNet(s.netNegentropy)}</span>
                    <button
                      type="button"
                      onClick={() => deleteSnapshot(s.id)}
                      className="p-1 rounded text-slate-500 hover:text-rose-400"
                      title={plain ? 'Delete this moment' : 'Delete this snapshot'}
                      aria-label={plain ? 'Delete this moment' : 'Delete this snapshot'}
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Empirical Nonlinear HRV & Temporal Irreversibility"
          classicalBody="Quantifies physiological complexity across four validated estimators: (1) Lag-1 Gaussian mutual information measuring short-term beat-to-beat predictability, (2) Detrended Fluctuation Analysis (DFA α1 short-range & α2 long-horizon 1/f scaling near 1.0), (3) Sample Entropy measuring stochastic dispersion, and (4) Porta & Guzik indices measuring asymmetry between cardiac acceleration and deceleration runs. Estimators without enough beats (α1 < 64, α2 < 150, SampEn < 30) are excluded and the remaining weights renormalized, and displayed values are smoothed over ~15 s."
          classicalFormula="I(X_t; X_{t+1}) = -½ ln(1 − r₁²)  ·  1/f Optimal Criticality: α₁ ≈ 1.00  ·  Time Symmetry Center: Porta = Guzik = 50%"
          frontierTitle="Fantappiè & Szent-Györgyi Dual-Wave Syntropy Model"
          frontierBody="Luigi Fantappiè noted that the relativistic wave equation yields both retarded (diverging, entropic) and advanced (converging, syntropic) solutions. Albert Szent-Györgyi and Oschman (2015) proposed that living organisms maintain negentropic organization by coupling biochemical order to converging syntropic attractors—mapped here as the balance between coherent fractal order and entropic dispersion."
          frontierCitation="Fantappiè L (1941) · Di Corpo U & Vannini A · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
