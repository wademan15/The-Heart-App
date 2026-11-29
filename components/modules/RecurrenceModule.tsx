import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Grid, Image as ImageIcon, Pause, Play, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { RQAMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionRangeControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  CELL,
  RQA_KUBIOS_DEFAULTS,
  RqaResult,
  RqaSettings,
  RqaState,
  RQA_STRUCTURE_Z,
  RQA_SURROGATE_COUNT,
  classifyRqa,
  computeRqa,
  computeSurrogates,
  rqaMinBeats,
  rqaStateBeats,
  sanitizeSettings,
  trappingIndex
} from '../../services/rqaEngine';

interface RecurrenceModuleProps {
  id: string;
  index: number;
  metrics: RQAMetrics;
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

type RqaFilter = 'ALL' | 'DET' | 'LAM';

interface TrendPoint {
  t: number;
  det: number;
  lam: number;
  rec: number;
}

const SETTINGS_KEY = 'heart.rqa.settings.v1';
/** The whole instrument refreshes on this calm cadence, not on every beat. */
const REFRESH_MS = 5000;
const TREND_SAMPLE_MS = REFRESH_MS;
const TREND_SPAN_MS = 5 * 60 * 1000;

const STATE_ACCENT: Record<RqaState, string> = {
  PERIODIC: '#22d3ee',
  LAMINAR: '#fbbf24',
  CHAOS: '#94a3b8',
  CALIBRATING: '#64748b'
};

const STATE_LABEL: Record<RqaState, { intuitive: string; empirical: string }> = {
  PERIODIC: { intuitive: 'Steady rhythm', empirical: 'PERIODIC' },
  LAMINAR: { intuitive: 'Slow & lingering', empirical: 'LAMINAR' },
  CHAOS: { intuitive: 'Loose & irregular', empirical: 'IRREGULAR' },
  CALIBRATING: { intuitive: 'Listening…', empirical: 'CALIBRATING' }
};

const COLORS = {
  diag: [34, 211, 238],
  vert: [251, 191, 36],
  both: [134, 239, 172],
  isoDark: [100, 116, 139],
  isoLight: [148, 163, 184],
  exclDark: [30, 41, 59],
  exclLight: [203, 213, 225],
  bgDark: [5, 8, 15],
  bgLight: [241, 245, 249]
} as const;

const loadSettings = (): RqaSettings => {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) return sanitizeSettings(JSON.parse(raw));
  } catch {
    /* storage unavailable */
  }
  return { ...RQA_KUBIOS_DEFAULTS };
};

const saveSettings = (s: RqaSettings) => {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
};

const downloadBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const keyOf = (x: number[]) =>
  `${x.length}:${x[0] ?? 0}:${x[x.length - 1] ?? 0}:${x[x.length - 2] ?? 0}`;

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

/** Build an n×n bitmap of the classified matrix (origin bottom-left, Eckmann convention). */
function buildMatrixBitmap(r: RqaResult, filter: RqaFilter, dark: boolean): HTMLCanvasElement | null {
  if (!r.ok || !r.cells || typeof document === 'undefined') return null;
  const n = r.n;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(n, n);
  const bg = dark ? COLORS.bgDark : COLORS.bgLight;
  const iso = dark ? COLORS.isoDark : COLORS.isoLight;
  const excl = dark ? COLORS.exclDark : COLORS.exclLight;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const cls = r.cells[i * n + j];
      let col: readonly number[] = bg;
      if (cls === CELL.EXCLUDED) col = excl;
      else if (cls === CELL.DIAGONAL) col = filter === 'LAM' ? bg : COLORS.diag;
      else if (cls === CELL.VERTICAL) col = filter === 'DET' ? bg : COLORS.vert;
      else if (cls === CELL.BOTH) col = filter === 'DET' ? COLORS.diag : filter === 'LAM' ? COLORS.vert : COLORS.both;
      else if (cls === CELL.ISOLATED) col = filter === 'ALL' ? iso : bg;
      const px = i;
      const py = n - 1 - j;
      const o = (py * n + px) * 4;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Recurrence Quantification Analysis (RQA).
 * Time-delay embedded RR recurrence plot with diagonal (DET) and vertical (LAM)
 * line classification, shuffle-surrogate significance, calm 5-minute trend,
 * tap/hover cell inspection, adjustable settings and CSV/PNG export.
 */
export const RecurrenceModule: React.FC<RecurrenceModuleProps> = ({
  id,
  index,
  metrics,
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

  const [filterMode, setFilterMode] = useState<RqaFilter>('ALL');
  const [settings, setSettingsState] = useState<RqaSettings>(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [frozenSeries, setFrozenSeries] = useState<number[] | null>(null);
  const [hover, setHover] = useState<{ i: number; j: number } | null>(null);
  const [trend, setTrend] = useState<TrendPoint[]>([]);

  const setSettings = useCallback((patch: Partial<RqaSettings>) => {
    setSettingsState(prev => {
      const next = sanitizeSettings({ ...prev, ...patch });
      saveSettings(next);
      return next;
    });
  }, []);

  const resetSettings = () => {
    const d = { ...RQA_KUBIOS_DEFAULTS };
    saveSettings(d);
    setSettingsState(d);
  };

  // --- Series: sampled from the live stream every REFRESH_MS so the plot and
  // readouts hold still between refreshes instead of changing on every beat ---
  const liveRef = useRef<number[]>(metrics.series || []);
  liveRef.current = metrics.series || [];
  const [sampledSeries, setSampledSeries] = useState<number[]>(() => liveRef.current);
  useEffect(() => {
    if (!isPowered || isMinimized) return;
    const pull = () => setSampledSeries(prev => (keyOf(prev) === keyOf(liveRef.current) ? prev : liveRef.current));
    pull();
    const timer = window.setInterval(pull, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [isPowered, isMinimized]);

  const series = frozenSeries || sampledSeries;
  const seriesKey = keyOf(series);
  const settingsKey = JSON.stringify(settings);
  const seriesRef = useRef(series);
  seriesRef.current = series;

  const result = useMemo(
    () => computeRqa(seriesRef.current, settings, { withCells: true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seriesKey, settingsKey]
  );
  const surrogate = useMemo(() => computeSurrogates(result, settings), [result, settings]);
  const state: RqaState = classifyRqa(result, surrogate);
  const accent = STATE_ACCENT[state];
  const stateLabel = isIntuitive ? STATE_LABEL[state].intuitive : STATE_LABEL[state].empirical;
  const minBeats = rqaMinBeats(settings);
  const stateBeats = rqaStateBeats(settings);

  // Clear trend when settings change, since values are not comparable across settings
  useEffect(() => {
    setTrend([]);
  }, [settingsKey]);

  // Sample the trend at a calm 5 s cadence (no sampling while frozen)
  useEffect(() => {
    if (frozenSeries || !result.ok || !isPowered) return;
    const now = Date.now();
    setTrend(prev => {
      const last = prev[prev.length - 1];
      if (last && now - last.t < TREND_SAMPLE_MS * 0.8) return prev;
      const next = [...prev, { t: now, det: result.det, lam: result.lam, rec: result.rec }];
      return next.filter(p => now - p.t <= TREND_SPAN_MS);
    });
  }, [result, frozenSeries, isPowered]);

  const bitmap = useMemo(() => buildMatrixBitmap(result, filterMode, isDarkMode), [result, filterMode, isDarkMode]);

  // --- Matrix drawing ---
  const layoutRef = useRef({ ox: 0, oy: 0, size: 0, n: 0 });
  const matrixDrawRef = useRef({ result, bitmap, hover, isDarkMode, minBeats, plain: isIntuitive });
  matrixDrawRef.current = { result, bitmap, hover, isDarkMode, minBeats, plain: isIntuitive };

  const handleMatrixDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { result: r, bitmap: bmp, hover: hv, isDarkMode: dark, minBeats: need, plain } = matrixDrawRef.current;
    ctx.clearRect(0, 0, width, height);
    const pad = 12;
    const size = Math.max(10, Math.min(width - pad * 2, height - pad * 2));
    const ox = (width - size) / 2;
    const oy = (height - size) / 2;
    layoutRef.current = { ox, oy, size, n: r.ok ? r.n : 0 };

    ctx.fillStyle = dark ? '#05080f' : '#f1f5f9';
    ctx.fillRect(ox, oy, size, size);

    if (!r.ok || !bmp) {
      // Static placeholder: no motion while calibrating
      const cx = ox + size / 2;
      const cy = oy + size / 2;
      ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(2, 132, 199, 0.16)';
      ctx.lineWidth = 1;
      [0.14, 0.28, 0.42].forEach(f => {
        ctx.beginPath();
        ctx.arc(cx, cy, size * f, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${plain ? 'Gathering heartbeats' : 'Collecting beats'} ${Math.min(r.beats, need)} / ${need}`, cx, cy + 4);
      ctx.textAlign = 'left';
    } else {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bmp, ox, oy, size, size);
      ctx.imageSmoothingEnabled = true;

      if (hv && hv.i >= 0 && hv.j >= 0 && hv.i < r.n && hv.j < r.n) {
        const cell = size / r.n;
        const px = ox + hv.i * cell;
        const py = oy + (r.n - 1 - hv.j) * cell;
        ctx.strokeStyle = dark ? 'rgba(248, 250, 252, 0.25)' : 'rgba(15, 23, 42, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + cell / 2, oy);
        ctx.lineTo(px + cell / 2, oy + size);
        ctx.moveTo(ox, py + cell / 2);
        ctx.lineTo(ox + size, py + cell / 2);
        ctx.stroke();
        ctx.strokeStyle = dark ? '#f8fafc' : '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px - 1, py - 1, Math.max(3, cell) + 2, Math.max(3, cell) + 2);
      }
    }

    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, size, size);
  };

  const pickCell = (e: React.PointerEvent<HTMLDivElement>) => {
    const { ox, oy, size, n } = layoutRef.current;
    if (!n) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - ox;
    const y = e.clientY - rect.top - oy;
    if (x < 0 || y < 0 || x >= size || y >= size) {
      if (hover) setHover(null);
      return;
    }
    const cell = size / n;
    const i = Math.floor(x / cell);
    const j = n - 1 - Math.floor(y / cell);
    if (!hover || hover.i !== i || hover.j !== j) setHover({ i, j });
  };

  // --- Trend drawing ---
  const trendDrawRef = useRef({ trend, isDarkMode, plain: isIntuitive });
  trendDrawRef.current = { trend, isDarkMode, plain: isIntuitive };

  const handleTrendDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { trend: pts, isDarkMode: dark, plain } = trendDrawRef.current;
    ctx.clearRect(0, 0, width, height);
    const padL = 28;
    const padR = 8;
    const padT = 8;
    const padB = 16;
    const w = width - padL - padR;
    const h = height - padT - padB;
    const grid = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
    const label = dark ? '#64748b' : '#64748b';

    ctx.font = '9px monospace';
    ctx.fillStyle = label;
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    [0, 25, 50, 75, 100].forEach(v => {
      const y = padT + h - (v / 100) * h;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + w, y);
      ctx.stroke();
      ctx.fillText(`${v}`, 4, y + 3);
    });
    ctx.fillText(plain ? '5 min ago' : '−5 min', padL, height - 4);
    ctx.textAlign = 'right';
    ctx.fillText('now', padL + w, height - 4);
    ctx.textAlign = 'left';

    if (pts.length < 2) {
      ctx.fillStyle = label;
      ctx.textAlign = 'center';
      ctx.font = '10px monospace';
      ctx.fillText(plain ? 'A new point is added every 5 seconds once the map is ready' : 'Trend fills in every 5 s once the matrix is ready', padL + w / 2, padT + h / 2);
      ctx.textAlign = 'left';
      return;
    }

    const now = pts[pts.length - 1].t;
    const xOf = (t: number) => padL + w - ((now - t) / TREND_SPAN_MS) * w;
    const yOf = (v: number) => padT + h - (Math.max(0, Math.min(100, v)) / 100) * h;
    const line = (key: 'det' | 'lam' | 'rec', color: string, dash: number[] = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.setLineDash(dash);
      ctx.beginPath();
      pts.forEach((p, k) => {
        const x = xOf(p.t);
        const y = yOf(p[key]);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    };
    line('rec', dark ? '#94a3b8' : '#64748b', [3, 3]);
    line('lam', '#fbbf24');
    line('det', '#22d3ee');
  };

  // --- Hover readout ---
  const hoverInfo = useMemo(() => {
    if (!hover || !result.ok || !result.cells) return null;
    const { i, j } = hover;
    const n = result.n;
    if (i < 0 || j < 0 || i >= n || j >= n) return null;
    const idx = i * n + j;
    const cls = result.cells[idx];
    let d = 0;
    for (let k = 0; k < settings.m; k++) {
      const diff = result.rr[i + k * settings.tau] - result.rr[j + k * settings.tau];
      d += diff * diff;
    }
    d = Math.sqrt(d);
    const clsName = isIntuitive
      ? cls === CELL.EXCLUDED
        ? 'Too close in time to compare'
        : cls === CELL.DIAGONAL
          ? `Part of a stripe · ${result.diagLen![idx]} beats long`
          : cls === CELL.VERTICAL
            ? `Part of a block · ${result.vertLen![idx]} beats long`
            : cls === CELL.BOTH
              ? 'Part of a stripe and a block'
              : cls === CELL.ISOLATED
                ? 'Look alike, but no pattern'
                : 'Not alike'
      : cls === CELL.EXCLUDED
        ? 'Theiler band (excluded)'
        : cls === CELL.DIAGONAL
          ? `Diagonal line · ${result.diagLen![idx]} beats`
          : cls === CELL.VERTICAL
            ? `Vertical line · ${result.vertLen![idx]} beats`
            : cls === CELL.BOTH
              ? `Diagonal ${result.diagLen![idx]} + vertical ${result.vertLen![idx]}`
              : cls === CELL.ISOLATED
                ? 'Isolated recurrence'
                : 'Not recurrent';
    return {
      i,
      j,
      rrI: result.rr[i],
      rrJ: result.rr[j],
      d,
      clsName,
      lagBeats: Math.abs(i - j)
    };
  }, [hover, result, settings.m, settings.tau, isIntuitive]);

  // --- Export ---
  const matrixWrapRef = useRef<HTMLDivElement>(null);

  const exportCsv = () => {
    const lines: string[] = [];
    lines.push('section,key,value');
    Object.entries(settings).forEach(([k, v]) => lines.push(`settings,${k},${v}`));
    const m: Array<[string, number | string]> = [
      ['state', state],
      ['beats', result.beats],
      ['vectors', result.n],
      ['eps_ms', result.eps.toFixed(2)],
      ['REC_pct', result.rec.toFixed(3)],
      ['DET_pct', result.det.toFixed(3)],
      ['L_mean', result.lMean.toFixed(3)],
      ['L_max', result.lmax],
      ['DIV', result.div.toFixed(4)],
      ['ENTR_bits', result.entr.toFixed(3)],
      ['LAM_pct', result.lam.toFixed(3)],
      ['TT', result.tt.toFixed(3)],
      ['V_max', result.vmax],
      ['surrogate_DET_mean', surrogate.detMean.toFixed(3)],
      ['surrogate_DET_sd', surrogate.detSd.toFixed(3)],
      ['surrogate_DET_z', surrogate.detZ.toFixed(3)],
      ['surrogate_LAM_z', surrogate.lamZ.toFixed(3)]
    ];
    m.forEach(([k, v]) => lines.push(`metrics,${k},${v}`));
    lines.push('');
    lines.push('trend_time_iso,DET_pct,LAM_pct,REC_pct');
    trend.forEach(p => lines.push(`${new Date(p.t).toISOString()},${p.det.toFixed(2)},${p.lam.toFixed(2)},${p.rec.toFixed(2)}`));
    lines.push('');
    lines.push('beat_index,rr_ms');
    result.rr.forEach((v, k) => lines.push(`${k + 1},${v.toFixed(1)}`));
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), `rqa-${stamp()}.csv`);
  };

  const exportPng = () => {
    const canvas = matrixWrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    canvas.toBlob(b => b && downloadBlob(b, `rqa-matrix-${stamp()}.png`), 'image/png');
  };

  const toggleFreeze = () => setFrozenSeries(prev => (prev ? null : sampledSeries.slice()));

  // --- Copy per lens ---
  const trapText = trappingIndex(result).toFixed(2);
  const zText = surrogate.ok ? `${surrogate.detZ >= 0 ? '+' : ''}${surrogate.detZ.toFixed(1)}` : '—';

  const coachingCue = !result.ok
    ? isIntuitive
      ? `Sit still and breathe normally. The map appears after about ${minBeats} heartbeats.`
      : `Accumulating ${minBeats} clean RR intervals (m=${settings.m}, τ=${settings.tau} embedding needs ${
          (settings.m - 1) * settings.tau
        } extra beats).`
    : state === 'CALIBRATING'
      ? isIntuitive
        ? `The map is live. A reliable pattern label needs about ${Math.max(1, stateBeats - result.beats)} more heartbeats.`
        : stateBeats > settings.window
          ? `Metrics are live, but a state label needs ${stateBeats} beats and the window is ${settings.window}. Widen the window or lower m·τ.`
          : `Metrics are live (${result.n} vectors). The surrogate test needs ${stateBeats} beats for a reliable state; ${Math.max(1, stateBeats - result.beats)} to go.`
    : state === 'PERIODIC'
      ? isIntuitive
        ? 'Your heart is cycling through a steady, repeating pattern, far more orderly than chance. Keep the same easy breathing.'
        : isFrontier
          ? `The trajectory keeps retracing earlier paths (L̄ ${result.lMean.toFixed(1)} beats, DET ${zText}σ above shuffle) without dwelling: a limit-cycle-like attractor.`
          : `DET ${result.det.toFixed(0)}% is ${zText}σ above shuffled surrogates and diagonals dominate verticals (trapping index ${trapText}): oscillatory structure.`
      : state === 'LAMINAR'
        ? isIntuitive
          ? 'Your rhythm is lingering at one level and drifting slowly instead of cycling. A slow, even breath usually brings the stripes back.'
          : isFrontier
            ? `Vertical trapping rivals diagonal flow (TT ${result.tt.toFixed(1)} vs L̄ ${result.lMean.toFixed(1)} beats): the system dwells in slowly changing, quasi-stationary states.`
            : `LAM ${result.lam.toFixed(0)}% with TT ${result.tt.toFixed(1)} beats against L̄ ${result.lMean.toFixed(1)} (trapping index ${trapText} ≥ 0.3): laminar, slowly varying states.`
        : isIntuitive
          ? 'Your beats are not following a repeating pattern right now; their order looks like chance. Slow exhales usually bring the stripes back.'
          : isFrontier
            ? `Recurrences are no more structured than a shuffled copy (DET ${zText}σ): weak determinism, high-dimensional or noise-dominated dynamics.`
            : `DET ${result.det.toFixed(0)}% is only ${zText}σ from shuffled surrogates (needs ≥ ${RQA_STRUCTURE_Z}σ): beat order adds no structure beyond chance.`;

  const L = isIntuitive
    ? {
        rec: ['Repeat rate', 'How often moments look alike'],
        det: ['Rhythm order', 'Repeats that form stripes'],
        lam: ['Stuck-ness', 'Repeats that form flat blocks'],
        sig: ['Beyond chance', 'Order vs a shuffled copy'],
        lmax: ['Longest echo', 'Longest repeated run'],
        lMean: ['Typical echo', 'Average run length'],
        tt: ['Pause length', 'How long it stays stuck'],
        entr: ['Pattern variety', 'Mix of run lengths'],
        filter: { ALL: 'Everything', DET: 'Stripes', LAM: 'Blocks' } as Record<RqaFilter, string>,
        legend: ['Stripes', 'Blocks', 'Both', 'Loose dots']
      }
    : {
        rec: ['Recurrence (REC)', result.ok ? `ε ${result.eps.toFixed(0)} ms` : 'Threshold ε'],
        det: ['Determinism (DET)', `Diagonal lines ≥ ${settings.lmin}`],
        lam: ['Laminarity (LAM)', `Vertical lines ≥ ${settings.vmin}`],
        sig: ['DET vs surrogate', surrogate.ok ? `Shuffle mean ${surrogate.detMean.toFixed(0)}%` : 'Shuffle test'],
        lmax: ['Max line (Lmax)', `DIV ${result.div.toFixed(3)}`],
        lMean: ['Mean line (L̄)', 'Diagonal length'],
        tt: ['Trapping time (TT)', `Vmax ${result.vmax} · trap ${trapText}`],
        entr: ['Line entropy (ENTR)', 'Shannon, diagonal'],
        filter: { ALL: 'All Points', DET: 'Diagonals', LAM: 'Verticals' } as Record<RqaFilter, string>,
        legend: [`Diagonal ≥${settings.lmin}`, `Vertical ≥${settings.vmin}`, 'Both', 'Isolated']
      };

  const fmt = (v: number, d = 1) => (result.ok ? v.toFixed(d) : '—');

  const panelCls = isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Heartbeat Pattern Map', empirical: 'Recurrence Quantification (RQA)' }}
      subtitle={isIntuitive ? `When your rhythm repeats itself · ${stateLabel}${frozenSeries ? ' · Paused' : ''}` : `Embedded RR Recurrence Plot · ${stateLabel}${frozenSeries ? ' · Frozen' : ''}`}
      icon={<Grid className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'Order' : 'DET'}
          value={result.ok ? result.det.toFixed(0) : '—'}
          unit="%"
          accentColor={accent}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={stateLabel}
      coachingAccentColor={accent}
      haloAccentHex={accent}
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
            <ActionSegmentedControl<RqaFilter>
              ariaLabel={isIntuitive ? 'Which patterns to show' : 'Recurrence matrix structure filter'}
              options={[
                { value: 'ALL', label: L.filter.ALL },
                { value: 'DET', label: L.filter.DET },
                { value: 'LAM', label: L.filter.LAM }
              ]}
              value={filterMode}
              onChange={setFilterMode}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionToggleButton
                active={!!frozenSeries}
                onClick={toggleFreeze}
                icon={frozenSeries ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenSeries ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={showSettings}
                onClick={() => setShowSettings(v => !v)}
                icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Adjust' : 'Settings'}
                accent="violet"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={false}
                onClick={exportCsv}
                icon={<Download className="w-3.5 h-3.5" />}
                label="CSV"
                accent="emerald"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={false}
                onClick={exportPng}
                icon={<ImageIcon className="w-3.5 h-3.5" />}
                label="PNG"
                accent="emerald"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {showSettings && (
          <div className={`rounded-xl border p-3 flex flex-col gap-3 ${panelCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-[11px] font-mono uppercase tracking-wider ${mutedText}`}>
                {isIntuitive ? 'Map settings' : 'RQA parameters'}
              </span>
              <div className="flex items-center gap-2">
                <ActionSegmentedControl<'SD' | 'FIXED_REC'>
                  ariaLabel={isIntuitive ? 'How alike two moments must be' : 'Threshold mode'}
                  options={[
                    { value: 'SD', label: isIntuitive ? 'Scale to my rhythm' : 'ε = k·√m·SD' },
                    { value: 'FIXED_REC', label: isIntuitive ? 'Fixed repeat rate' : 'Fixed REC' }
                  ]}
                  value={settings.epsMode}
                  onChange={v => setSettings({ epsMode: v })}
                  accent="violet"
                  isDarkMode={isDarkMode}
                />
                <ActionToggleButton
                  active={false}
                  onClick={resetSettings}
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                  label={isIntuitive ? 'Reset' : 'Kubios defaults'}
                  accent="violet"
                  isDarkMode={isDarkMode}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
              <ActionRangeControl label={isIntuitive ? 'Beats per snapshot' : 'Embed m'} value={settings.m} min={1} max={16} step={1} valueLabel={`${settings.m}`} onChange={v => setSettings({ m: v })} accent="violet" isDarkMode={isDarkMode} />
              <ActionRangeControl label={isIntuitive ? 'Beat spacing' : 'Delay τ'} value={settings.tau} min={1} max={6} step={1} valueLabel={`${settings.tau}b`} onChange={v => setSettings({ tau: v })} accent="violet" isDarkMode={isDarkMode} />
              {settings.epsMode === 'SD' ? (
                <ActionRangeControl label={isIntuitive ? 'How alike' : 'ε factor k'} value={settings.epsFactor} min={0.3} max={2} step={0.1} valueLabel={`${settings.epsFactor.toFixed(1)}`} onChange={v => setSettings({ epsFactor: v })} accent="violet" isDarkMode={isDarkMode} />
              ) : (
                <ActionRangeControl label={isIntuitive ? 'Repeat rate' : 'Target REC'} value={settings.recTarget} min={1} max={20} step={0.5} valueLabel={`${settings.recTarget}%`} onChange={v => setSettings({ recTarget: v })} accent="violet" isDarkMode={isDarkMode} />
              )}
              <ActionRangeControl label={isIntuitive ? 'Skip nearby beats' : 'Theiler w'} value={settings.theiler} min={1} max={20} step={1} valueLabel={`${settings.theiler}b`} onChange={v => setSettings({ theiler: v })} accent="violet" isDarkMode={isDarkMode} />
              <ActionRangeControl label={isIntuitive ? 'Shortest stripe' : 'Min diag l'} value={settings.lmin} min={2} max={10} step={1} valueLabel={`${settings.lmin}b`} onChange={v => setSettings({ lmin: v })} accent="violet" isDarkMode={isDarkMode} />
              <ActionRangeControl label={isIntuitive ? 'Shortest block' : 'Min vert v'} value={settings.vmin} min={2} max={10} step={1} valueLabel={`${settings.vmin}b`} onChange={v => setSettings({ vmin: v })} accent="violet" isDarkMode={isDarkMode} />
              <ActionRangeControl label={isIntuitive ? 'Beats shown' : 'Window'} value={settings.window} min={100} max={300} step={10} valueLabel={`${settings.window}b`} onChange={v => setSettings({ window: v })} accent="violet" isDarkMode={isDarkMode} />
            </div>
            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
              {isIntuitive ? (
                'Reset brings back the standard settings. "Fixed repeat rate" keeps the map equally full as your rhythm changes, so the numbers stay comparable. Changing a setting restarts the 5-minute line.'
              ) : (
                <>
              Kubios HRV defaults: m=10, τ=1, ε=√m·SD, lmin=2. Fixed REC holds the point density constant so
              DET and LAM stay comparable as your variability changes. A larger Theiler window drops pairs
              that are close in time. Changing settings restarts the trend.
                </>
              )}
            </p>
          </div>
        )}

        {/* Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 text-cyan-400">
              <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400 inline-block" /> {L.legend[0]}
            </span>
            <span className="flex items-center gap-1.5 text-amber-400">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" /> {L.legend[1]}
            </span>
            <span className="flex items-center gap-1.5 text-green-300">
              <span className="w-2.5 h-2.5 rounded-xs bg-green-300 inline-block" /> {L.legend[2]}
            </span>
            <span className={`flex items-center gap-1.5 ${mutedText}`}>
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-500 inline-block" /> {L.legend[3]}
            </span>
          </div>
          <span style={{ color: accent }} className="font-semibold">
            {stateLabel}
          </span>
        </div>

        {/* Matrix */}
        <div
          ref={matrixWrapRef}
          className={`w-full h-72 rounded-xl border overflow-hidden touch-none ${panelCls}`}
          onPointerMove={pickCell}
          onPointerDown={pickCell}
          onPointerLeave={e => {
            if (e.pointerType === 'mouse') setHover(null);
          }}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${seriesKey}-${settingsKey}-${filterMode}-${isDarkMode}-${globalLens}-${hover ? `${hover.i},${hover.j}` : '-'}`}
            onDraw={handleMatrixDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Map of which heartbeat moments look alike, colored by stripes and blocks' : 'Recurrence plot of embedded RR intervals, colored by diagonal and vertical line structure'}
          />
        </div>

        {/* Cell readout (fixed line, no floating tooltip) */}
        <div className={`text-[11px] font-mono min-h-[1.25rem] ${mutedText}`}>
          {hoverInfo ? (
            isIntuitive ? (
              <>
                Beat {hoverInfo.i + 1} and beat {hoverInfo.j + 1} ({hoverInfo.lagBeats} beats apart) ·{' '}
                {hoverInfo.rrI.toFixed(0)} ms gap vs {hoverInfo.rrJ.toFixed(0)} ms gap · {hoverInfo.clsName}
              </>
            ) : (
              <>
                i={hoverInfo.i + 1}, j={hoverInfo.j + 1} (lag {hoverInfo.lagBeats}) · RRᵢ {hoverInfo.rrI.toFixed(0)} ms, RRⱼ{' '}
                {hoverInfo.rrJ.toFixed(0)} ms · ‖xᵢ−xⱼ‖ {hoverInfo.d.toFixed(0)} {hoverInfo.d <= result.eps ? '≤' : '>'} ε{' '}
                {result.eps.toFixed(0)} · {hoverInfo.clsName}
              </>
            )
          ) : result.ok ? (
            isIntuitive ? 'Tap or hover the map to compare two moments.' : 'Hover or tap a cell to inspect the vector pair.'
          ) : (
            ''
          )}
        </div>

        {/* Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout label={L.rec[0]} value={fmt(result.rec)} unit="%" sublabel={L.rec[1]} isDarkMode={isDarkMode} />
          <MetricReadout label={L.det[0]} value={fmt(result.det)} unit="%" sublabel={L.det[1]} accentColor="#22d3ee" isDarkMode={isDarkMode} />
          <MetricReadout label={L.lam[0]} value={fmt(result.lam)} unit="%" sublabel={L.lam[1]} accentColor="#fbbf24" isDarkMode={isDarkMode} />
          <MetricReadout
            label={L.sig[0]}
            value={result.ok && surrogate.ok ? zText : '—'}
            unit={isIntuitive ? undefined : 'σ'}
            sublabel={L.sig[1]}
            accentColor={surrogate.ok && surrogate.detZ >= RQA_STRUCTURE_Z ? '#22d3ee' : undefined}
            tooltip={isIntuitive ? 'Compares your beat order with the same beats shuffled randomly. A high number means the pattern is real, not chance.' : `How far DET sits above ${RQA_SURROGATE_COUNT} shuffled copies of the same beats, thresholded by the same rule. With embedding, even random beats score DET near 90%, so this is the number that shows real structure. ${RQA_STRUCTURE_Z}σ or more means it is very unlikely to be chance.`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout label={L.lmax[0]} value={result.ok ? result.lmax : '—'} unit="beats" sublabel={L.lmax[1]} isDarkMode={isDarkMode} />
          <MetricReadout label={L.lMean[0]} value={fmt(result.lMean)} unit="beats" sublabel={L.lMean[1]} isDarkMode={isDarkMode} />
          <MetricReadout label={L.tt[0]} value={fmt(result.tt)} unit="beats" sublabel={L.tt[1]} isDarkMode={isDarkMode} />
          <MetricReadout label={L.entr[0]} value={fmt(result.entr, 2)} unit={isIntuitive ? undefined : 'bits'} sublabel={L.entr[1]} isDarkMode={isDarkMode} />
        </div>

        {/* Trend */}
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className={mutedText}>{isIntuitive ? 'Last 5 minutes' : '5-min trend · refreshed every 5 s'}</span>
            <div className="flex items-center gap-3">
              <span className="text-cyan-400">{isIntuitive ? 'Order' : 'DET'}</span>
              <span className="text-amber-400">{isIntuitive ? 'Stuck-ness' : 'LAM'}</span>
              <span className={mutedText}>{isIntuitive ? 'Repeat rate' : 'REC'} ({isIntuitive ? 'dotted' : 'dashed'})</span>
            </div>
          </div>
          <div className={`w-full h-28 rounded-xl border overflow-hidden ${panelCls}`}>
            <CanvasStage
              mode="ondemand"
              redrawKey={`${trend.length}-${trend[trend.length - 1]?.t ?? 0}-${isDarkMode}-${globalLens}`}
              onDraw={handleTrendDraw}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'How order, stuck-ness and repeat rate changed over 5 minutes' : 'Five-minute trend of determinism, laminarity and recurrence rate'}
            />
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Eckmann–Marwan Recurrence Plot (embedded RR)"
          classicalBody={`RR intervals are embedded into ${settings.m}-dimensional vectors (delay τ=${settings.tau}). A cell (i, j) is recurrent when two vectors lie within ε. Diagonal lines ≥ lmin give DET, L̄ and Lmax (how long trajectories run in parallel); vertical lines ≥ vmin give LAM and TT (how long the system stays trapped in one state). Cells within the Theiler window are excluded. Because neighbouring embedded vectors share samples, raw DET is high even for noise, so DET and LAM are judged against shuffled surrogates; the state is PERIODIC when diagonals dominate and LAMINAR when the trapping index (LAM/DET)·(TT/L̄) reaches 0.3.`}
          classicalFormula="xᵢ = (RRᵢ, RRᵢ₊τ, …, RRᵢ₊₍ₘ₋₁₎τ)   R(i,j) = Θ(ε − ‖xᵢ − xⱼ‖)   DET = Σₗ≥ₗₘᵢₙ l·P(l) / Σ R   LAM = Σᵥ≥ᵥₘᵢₙ v·P(v) / Σ R"
          frontierTitle="Temporal Phase Memory Topology"
          frontierBody="Diagonals are echoes: stretches where the autonomic trajectory retraces an earlier path. Verticals are dwell states where the trajectory lingers. Watching DET and LAM shift relative to a shuffled baseline shows transitions between rigid locking, resilient periodic coherence, and unstructured noise."
          frontierCitation="Marwan et al. (2007) Physics Reports 438:237 · Zbilut & Webber (1992) · Tarvainen et al. (2014) Kubios HRV"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
