import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Sprout, Bookmark, Pause, Play, X, Wind, NotebookPen, Trash2, Check } from 'lucide-react';
import { MSEMetrics, AdvancedComplexityMetrics, CimvaCsdMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import {
  RESILIENCE_MIN_BEATS,
  RESILIENCE_MIN_MATCHES,
  RESILIENCE_SURROGATES
} from '../../services/complexity';
import { SpectrumFluid, monotoneTangents, traceMonotoneSpline } from '../../services/superfluidSpectrum';

import type { CimvaPersonalBaseline } from '../../services/criticalityCimva';

interface ResilienceModuleProps {
  id: string;
  index: number;
  mse?: MSEMetrics;
  advancedComplexity?: AdvancedComplexityMetrics;
  cimvaCsd?: CimvaCsdMetrics;
  cimvaBaseline?: CimvaPersonalBaseline | null;
  onCaptureCimvaBaseline?: () => void;
  onClearCimvaBaseline?: () => void;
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

type ViewMode = 'FUZZY_CSD' | 'SPLIT' | 'CURVE' | 'CANOPY';
/** 0 collecting · 1 low · 2 mid · 3 high · 4 no temporal structure (indistinguishable from shuffled beats) */
type StatusLevel = 0 | 1 | 2 | 3 | 4;

interface AnchorRecord {
  entropy: number[];
  ci: number;
  ts: number;
}
interface LogRecord {
  ts: number;
  ci: number;
  meanSe: number;
  /** Across-scale slope advantage over the shuffled surrogate (entropy per scale). */
  persistence: number | null;
  beats: number;
  /** Saved silently by the module (at most once per 10 min) rather than by the Log button. */
  auto?: boolean;
}
interface StoredResilience {
  anchor: AnchorRecord | null;
  log: LogRecord[];
}

const STORAGE_KEY = 'heart.resilience.v2';
const MAX_LOG = 200;
const TREND_POINTS = 40;
const AUTO_LOG_MS = 10 * 60 * 1000;
const MIN_BAND_N = 5;
const EMA_ALPHA = 0.4;
const TWEEN_MS = 1800;
const SCALE_GRID = [0, 1, 2, 3, 4];
const LEVEL_THRESHOLDS = [0.6, 1.1]; // mean SampEn per defined scale
const HYSTERESIS = 0.06;
const STATUS_COLORS = ['#94a3b8', '#fbbf24', '#38bdf8', '#2dd4bf', '#a78bfa'];
const P_SIG = 0.05;

const loadStored = (): StoredResilience => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { anchor: null, log: [] };
    const parsed = JSON.parse(raw);
    return {
      anchor: parsed?.anchor && Array.isArray(parsed.anchor.entropy) ? parsed.anchor : null,
      log: Array.isArray(parsed?.log) ? parsed.log.slice(0, MAX_LOG) : []
    };
  } catch {
    return { anchor: null, log: [] };
  }
};

const saveStored = (data: StoredResilience) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable: keep in-memory only */
  }
};

const nextLevel = (
  prev: StatusLevel,
  meanSe: number,
  calibrating: boolean,
  unstructured: boolean
): StatusLevel => {
  if (calibrating) return 0;
  // High entropy alone is not complexity: uncorrelated noise scores highest of all.
  if (unstructured) return 4;
  if (prev === 4) prev = 0;
  const raw: StatusLevel = meanSe >= LEVEL_THRESHOLDS[1] ? 3 : meanSe >= LEVEL_THRESHOLDS[0] ? 2 : 1;
  if (prev === 0 || raw === prev) return raw;
  // Only move one boundary when clearly past it, so the label does not flicker.
  if (raw > prev) {
    const boundary = LEVEL_THRESHOLDS[prev - 1];
    return meanSe >= boundary + HYSTERESIS ? raw : prev;
  }
  const boundary = LEVEL_THRESHOLDS[prev - 2];
  return meanSe <= boundary - HYSTERESIS ? raw : prev;
};

const LENS_COPY: Record<
  ScienceLens,
  {
    header: string;
    status: [string, string, string, string, string];
    ci: string;
    ciSub: string;
    fine: string;
    fineSub: string;
    coarse: string;
    margin: string;
    marginSub: string;
    curveTitle: string;
    canopyTitle: string;
  }
> = {
  INTUITIVE: {
    header: 'Resilience',
    status: ['Warming up', 'Very regular', 'Flexible', 'Richly adaptable', 'Scattered, no clear pattern'],
    ci: 'Resilience Score',
    ciSub: 'Richness across all zoom levels',
    fine: 'Up Close',
    fineSub: 'Beat-to-beat richness',
    coarse: 'Big Picture',
    margin: 'Holds Up Zoomed Out',
    marginSub: 'vs. shuffled beats',
    curveTitle: 'Richness at each zoom level',
    canopyTitle: 'Resilience tree'
  },
  CLASSICAL: {
    header: 'RCMSE CI',
    status: ['Collecting Beats', 'Low Complexity (Regular)', 'Moderate Complexity', 'High Multi-Scale Complexity', 'Unstructured (Noise-Like)'],
    ci: 'Complexity Index',
    ciSub: 'Σ SampEn τ1..τ5',
    fine: 'SampEn τ1',
    fineSub: 'Beat-to-beat',
    coarse: 'SampEn τ5',
    margin: 'Slope vs Surrogate',
    marginSub: 'Δ SampEn per scale',
    curveTitle: 'RCMSE curve (m=2, r=0.15σ)',
    canopyTitle: 'Canopy'
  },
  FRONTIER: {
    header: 'Canopy CI',
    status: ['Seeding Scales', 'Tightly Entrained Scales', 'Adaptive Branching', 'Deep Fractal Resilience', 'Uncoupled Scales (Noise-Like)'],
    ci: 'Complexity Canopy',
    ciSub: 'Nested-scale information',
    fine: 'Fine-Scale Info',
    fineSub: 'τ1 exchange',
    coarse: 'Coarse-Scale Info',
    margin: 'Scale Persistence',
    marginSub: 'Cross-scale memory',
    curveTitle: 'Information across temporal horizons',
    canopyTitle: 'Fractal canopy'
  }
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Multi-Scale Entropy & Resilience.
 * Artifact-cleaned Refined Composite MSE (τ1..τ5) with a shuffled-surrogate
 * rank test, calm EMA-smoothed readouts, persistent anchor/trend and tri-lens copy.
 */
export const ResilienceModule: React.FC<ResilienceModuleProps> = ({
  id,
  index,
  mse,
  advancedComplexity,
  cimvaCsd,
  cimvaBaseline,
  onCaptureCimvaBaseline,
  onClearCimvaBaseline,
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
  const copy = LENS_COPY[globalLens] || LENS_COPY.CLASSICAL;

  const [viewMode, setViewMode] = useState<ViewMode>('FUZZY_CSD');
  const [stored, setStored] = useState<StoredResilience>(() => loadStored());
  const [isFrozen, setIsFrozen] = useState(false);
  const [swayOn, setSwayOn] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [justLogged, setJustLogged] = useState(false);

  // Smoothed display state, advanced only when the engine publishes a new computation.
  const [display, setDisplay] = useState<{
    entropy: number[];
    valid: boolean[];
    surrogate: number[];
    surLo: number[];
    surHi: number[];
    surValid: boolean[];
    /** null until all five scales are defined: a partial sum would read as falsely low. */
    ci: number | null;
    meanSe: number;
    persistence: number | null;
    persistenceSig: boolean;
    /** null = not testable yet, true = τ1 entropy below every shuffle. */
    structured: boolean | null;
    surrogateCount: number;
    beats: number;
    artifactPct: number;
    level: StatusLevel;
    computedAt: number;
  }>({
    entropy: [0, 0, 0, 0, 0],
    valid: [false, false, false, false, false],
    surrogate: [0, 0, 0, 0, 0],
    surLo: [0, 0, 0, 0, 0],
    surHi: [0, 0, 0, 0, 0],
    surValid: [false, false, false, false, false],
    ci: null,
    meanSe: 0,
    persistence: null,
    persistenceSig: false,
    structured: null,
    surrogateCount: 0,
    beats: 0,
    artifactPct: 0,
    level: 0,
    computedAt: 0
  });

  const fluidRef = useRef({
    ent: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    sur: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    surLo: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    surHi: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    xs: new Float32Array(5),
    ys: new Float32Array(5),
    hiYs: new Float32Array(5),
    loYs: new Float32Array(5)
  });
  // Verdict flips (structured / significant) need two consecutive agreeing updates.
  const flipRef = useRef({ structured: 0, persistence: 0 });

  const lastSeenAt = useRef<number>(0);
  useEffect(() => {
    if (!mse || isFrozen) return;
    const at = mse.computedAt ?? 0;
    // Legacy producers (no computedAt) are throttled here instead.
    const now = Date.now();
    if (at ? at === lastSeenAt.current : now - lastSeenAt.current < 5000) return;
    lastSeenAt.current = at || now;

    const n = 5;
    const pick = (arr: number[] | undefined) => Array.from({ length: n }, (_, i) => arr?.[i] ?? 0);
    const ent = pick(mse.entropy);
    const valid = Array.from({ length: n }, (_, i) =>
      mse.valid ? !!mse.valid[i] : (mse.entropy?.[i] ?? 0) > 0.01
    );
    const surValid = Array.from({ length: n }, (_, i) => !!mse.surrogateValid?.[i]);
    const sur = pick(mse.surrogateEntropy);
    const surLo = pick(mse.surrogateLo);
    const surHi = pick(mse.surrogateHi);
    const allValid = valid.every(Boolean);

    setDisplay(prev => {
      const ema = (prevVals: number[], prevOk: boolean[], vals: number[], ok: boolean[]) =>
        vals.map((v, i) => (!ok[i] ? prevVals[i] : prevOk[i] ? lerp(prevVals[i], v, EMA_ALPHA) : v));
      const smoothed = ema(prev.entropy, prev.valid, ent, valid);
      const ci = allValid ? smoothed.reduce((a, v) => a + v, 0) : null;
      const meanSe = ci !== null ? ci / n : 0;

      const rawPersistence =
        mse.scaleSlope !== undefined && mse.surrogateSlope !== undefined
          ? mse.scaleSlope - mse.surrogateSlope
          : null;
      const persistence =
        rawPersistence === null
          ? null
          : prev.persistence === null
            ? rawPersistence
            : lerp(prev.persistence, rawPersistence, EMA_ALPHA);

      const settle = (key: 'structured' | 'persistence', prevVal: boolean | null, raw: boolean | null) => {
        if (raw === null) return prevVal;
        if (prevVal === null || raw === prevVal) {
          flipRef.current[key] = 0;
          return raw;
        }
        flipRef.current[key] += 1;
        if (flipRef.current[key] >= 2) {
          flipRef.current[key] = 0;
          return raw;
        }
        return prevVal;
      };
      const structured = settle(
        'structured',
        prev.structured,
        mse.structureP !== undefined ? mse.structureP <= P_SIG : null
      );
      const persistenceSig = !!settle(
        'persistence',
        prev.persistenceSig,
        mse.persistenceP !== undefined ? mse.persistenceP <= P_SIG : null
      );

      return {
        entropy: smoothed,
        valid,
        surrogate: ema(prev.surrogate, prev.surValid, sur, surValid),
        surLo: ema(prev.surLo, prev.surValid, surLo, surValid),
        surHi: ema(prev.surHi, prev.surValid, surHi, surValid),
        surValid,
        ci,
        meanSe,
        persistence,
        persistenceSig,
        structured,
        surrogateCount: mse.surrogateCount ?? 0,
        beats: mse.beatsUsed ?? 0,
        artifactPct: mse.artifactPct ?? 0,
        level: nextLevel(prev.level, meanSe, ci === null, structured === false),
        computedAt: at || now
      };
    });
    setTransitioning(true);
  }, [mse, isFrozen]);

  useEffect(() => {
    if (!transitioning) return;
    const t = window.setTimeout(() => setTransitioning(false), TWEEN_MS + 100);
    return () => window.clearTimeout(t);
  }, [transitioning, display.computedAt]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  useEffect(() => {
    if (!justLogged) return;
    const t = window.setTimeout(() => setJustLogged(false), 2500);
    return () => window.clearTimeout(t);
  }, [justLogged]);

  const updateStored = (next: StoredResilience) => {
    setStored(next);
    saveStored(next);
  };

  const anchor = stored.anchor;
  const personalBand = useMemo(() => {
    const vals = stored.log.map(r => r.ci).filter(Number.isFinite);
    if (vals.length < MIN_BAND_N) return null;
    const mean = vals.reduce((a, v) => a + v, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / (vals.length - 1));
    return { mean, sd, n: vals.length };
  }, [stored.log]);

  const calibrating = display.level === 0;
  const statusColor = STATUS_COLORS[display.level];
  const statusLabel = copy.status[display.level];
  const validCount = display.valid.filter(Boolean).length;
  const scale1 = display.entropy[0] || 0;
  const scale5 = display.entropy[4] || 0;
  const ciText = display.ci !== null ? display.ci.toFixed(2) : '—';
  const deltaCi = anchor && display.ci !== null ? display.ci - anchor.ci : null;
  const zScore =
    personalBand && display.ci !== null
      ? (display.ci - personalBand.mean) / Math.max(0.15, personalBand.sd)
      : null;
  const persistenceText =
    display.persistence === null
      ? '—'
      : `${display.persistence >= 0 ? '+' : ''}${display.persistence.toFixed(2)}`;

  const logChrono = useMemo(() => stored.log.slice(0, TREND_POINTS).reverse(), [stored.log]);
  const canLogToMemory = coherenceScore !== undefined;

  const drawRef = useRef({
    display,
    anchor,
    viewMode,
    isFrozen,
    swayOn,
    isDarkMode,
    statusColor,
    copy,
    advancedComplexity,
    cimvaCsd
  });
  drawRef.current = {
    display,
    anchor,
    viewMode,
    isFrozen,
    swayOn,
    isDarkMode,
    statusColor,
    copy,
    advancedComplexity,
    cimvaCsd
  };

  const handleDraw = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const {
      display: d,
      anchor: base,
      viewMode: vm,
      isFrozen: frz,
      swayOn: sw,
      isDarkMode: dark,
      statusColor: color,
      copy: cp,
      advancedComplexity: adv,
      cimvaCsd: csd
    } = drawRef.current;
    const fl = fluidRef.current;
    ctx.clearRect(0, 0, width, height);

    if (vm === 'FUZZY_CSD') {
      const padT = 20;
      const padB = 24;
      const splitX = Math.floor(width * 0.6);
      const muted = dark ? '#94a3b8' : '#475569';
      const grid = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

      // --- LEFT: 20-Scale Multiscale Fuzzy Entropy (Area 1-5 vs Area 6-20) ---
      const padL = 32;
      const padR = 12;
      const plotW = Math.max(50, splitX - padL - padR);
      const plotH = Math.max(40, height - padT - padB);
      const maxY = 2.6;
      const mapFx = (scale: number) => padL + ((scale - 1) / 19) * plotW;
      const mapFy = (val: number) => padT + plotH - (Math.min(maxY, Math.max(0, val)) / maxY) * plotH;

      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, padT, plotW, plotH);

      // Shade Area 1-5 vs Area 6-20 split at scale 5
      const x5 = mapFx(5);
      ctx.fillStyle = dark ? 'rgba(45,212,191,0.06)' : 'rgba(13,148,136,0.06)';
      ctx.fillRect(padL, padT, x5 - padL, plotH);
      ctx.fillStyle = dark ? 'rgba(56,189,248,0.05)' : 'rgba(2,132,199,0.05)';
      ctx.fillRect(x5, padT, padL + plotW - x5, plotH);

      if (adv?.ready && adv.fuzzyEntropy.length > 0) {
        ctx.beginPath();
        adv.fuzzyEntropy.forEach((v, idx) => {
          const x = mapFx(adv.fuzzyScales[idx] ?? idx + 1);
          const y = mapFy(v);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 2;
        ctx.stroke();

        adv.fuzzyEntropy.forEach((v, idx) => {
          const x = mapFx(adv.fuzzyScales[idx] ?? idx + 1);
          const y = mapFy(v);
          ctx.beginPath();
          ctx.arc(x, y, 2.3, 0, Math.PI * 2);
          ctx.fillStyle = idx < 5 ? '#2dd4bf' : '#38bdf8';
          ctx.fill();
        });
      } else {
        ctx.fillStyle = muted;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Collecting beats for 20-scale FuzzyEn…', padL + plotW / 2, padT + plotH / 2);
      }

      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('2.6', padL - 4, mapFy(2.6) + 4);
      ctx.fillText('1.3', padL - 4, mapFy(1.3) + 4);
      ctx.fillText('0.0', padL - 4, padT + plotH);
      ctx.textAlign = 'center';
      [1, 5, 10, 15, 20].forEach(sc => ctx.fillText(`τ${sc}`, mapFx(sc), height - 6));
      ctx.textAlign = 'left';
      ctx.fillText(
        `FuzzyEn (τ1..20) · A1–5 ${adv?.ready ? adv.fuzzyArea1to5.toFixed(1) : '--'} · A6–20 ${adv?.ready ? adv.fuzzyArea6to20.toFixed(1) : '--'}`,
        padL + 2,
        padT - 6
      );

      // Divider
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(splitX, padT);
      ctx.lineTo(splitX, padT + plotH);
      ctx.stroke();

      // --- RIGHT: Ahmad & Seely CIMVA Rolling Lag-1 AC & Critical Slowing Down ---
      const rx0 = splitX + 14;
      const rw = Math.max(40, width - rx0 - 12);
      ctx.strokeStyle = grid;
      ctx.strokeRect(rx0, padT, rw, plotH);

      const hist = csd?.history ?? [];
      if (hist.length >= 2) {
        const mapCx = (i: number) => rx0 + (i / Math.max(1, hist.length - 1)) * rw;
        const mapAcY = (ac: number) => padT + plotH - ((Math.max(-0.5, Math.min(1, ac)) + 0.5) / 1.5) * plotH;

        // Critical Slowing Down warning threshold at lag-1 AC = 0.85
        const yWarn = mapAcY(0.85);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(251,191,36,0.55)';
        ctx.beginPath();
        ctx.moveTo(rx0, yWarn);
        ctx.lineTo(rx0 + rw, yWarn);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        hist.forEach((pt, idx) => {
          const x = mapCx(idx);
          const y = mapAcY(pt.lag1Ac);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = csd?.csdRiskLevel === 'TIPPING_RISK' ? '#fb7185' : csd?.csdRiskLevel === 'EARLY_WARNING' ? '#fbbf24' : '#38bdf8';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = muted;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('CIMVA rolling lag-1 AC…', rx0 + rw / 2, padT + plotH / 2);
      }

      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`CIMVA Lag-1 AC · ${csd?.ready ? csd.lag1Autocorr.toFixed(2) : '--'}`, rx0 + 2, padT - 6);
      ctx.fillText(`${csd?.windowsCount ?? 0} windows (10m/2m)`, rx0 + 2, height - 6);
      return;
    }

    const hasAnyEnt = d.valid.some(Boolean);
    const hasAnySur = d.surValid.some(Boolean);
    if (!hasAnyEnt) {
      fl.ent.reset();
    } else if (frz) {
      fl.ent.snap(SCALE_GRID, d.entropy);
    } else {
      fl.ent.step(SCALE_GRID, d.entropy, dt);
    }

    if (!hasAnySur) {
      fl.sur.reset();
      fl.surLo.reset();
      fl.surHi.reset();
    } else if (frz) {
      fl.sur.snap(SCALE_GRID, d.surrogate);
      fl.surLo.snap(SCALE_GRID, d.surLo);
      fl.surHi.snap(SCALE_GRID, d.surHi);
    } else {
      fl.sur.step(SCALE_GRID, d.surrogate, dt);
      fl.surLo.step(SCALE_GRID, d.surLo, dt);
      fl.surHi.step(SCALE_GRID, d.surHi, dt);
    }

    const ent: ArrayLike<number> = fl.ent.ready ? fl.ent.values : d.entropy;
    const surVals: ArrayLike<number> = fl.sur.ready ? fl.sur.values : d.surrogate;
    const surLoVals: ArrayLike<number> = fl.surLo.ready ? fl.surLo.values : d.surLo;
    const surHiVals: ArrayLike<number> = fl.surHi.ready ? fl.surHi.values : d.surHi;
    const muted = dark ? '#94a3b8' : '#475569';

    const padT = 20;
    const padB = 26;
    const splitX = vm === 'SPLIT' ? width * 0.58 : vm === 'CURVE' ? width : 0;

    if (vm !== 'CANOPY') {
      const padL = 34;
      const padR = 16;
      const plotW = Math.max(60, splitX - padL - padR);
      const plotH = height - padT - padB;
      const maxY = 3.0;
      const n = SCALE_GRID.length;
      const mapX = (idx: number) => padL + (idx / Math.max(1, n - 1)) * plotW;
      const mapY = (val: number) => padT + plotH - (Math.min(maxY, Math.max(0, val)) / maxY) * plotH;

      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
      ctx.lineWidth = 1;
      [1, 2, 3].forEach(v => {
        const y = mapY(v);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
      });

      // Strokes contiguous defined scale runs as zero-overshoot monotone cubic splines.
      const strokeDefinedSpline = (vals: ArrayLike<number>, ok: boolean[]) => {
        let i = 0;
        while (i < n) {
          if (!ok[i]) {
            i++;
            continue;
          }
          let count = 0;
          while (i < n && ok[i]) {
            fl.xs[count] = mapX(i);
            fl.ys[count] = mapY(vals[i]);
            count++;
            i++;
          }
          if (count >= 2) {
            ctx.beginPath();
            traceMonotoneSpline(ctx, fl.xs, fl.ys, count);
            ctx.stroke();
          }
        }
      };

      const validIdx = d.valid.map((ok, i) => (ok ? i : -1)).filter(i => i >= 0);
      const hasData = validIdx.length > 0;
      const surIdx = d.surValid.map((ok, i) => (ok ? i : -1)).filter(i => i >= 0);

      // Shuffled-surrogate ensemble: monotone-spline min–max envelope plus dashed mean (slate)
      if (hasData && surIdx.length > 0) {
        let idx = 0;
        while (idx < n) {
          if (!d.surValid[idx]) {
            idx++;
            continue;
          }
          let count = 0;
          while (idx < n && d.surValid[idx]) {
            fl.xs[count] = mapX(idx);
            fl.hiYs[count] = mapY(surHiVals[idx]);
            fl.loYs[count] = mapY(surLoVals[idx]);
            count++;
            idx++;
          }
          if (count >= 2) {
            ctx.beginPath();
            traceMonotoneSpline(ctx, fl.xs, fl.hiYs, count);
            ctx.lineTo(fl.xs[count - 1], fl.loYs[count - 1]);
            const mLo = monotoneTangents(fl.xs, fl.loYs, count);
            for (let k = count - 2; k >= 0; k--) {
              const h = (fl.xs[k + 1] - fl.xs[k]) / 3;
              ctx.bezierCurveTo(
                fl.xs[k + 1] - h,
                fl.loYs[k + 1] - mLo[k + 1] * h,
                fl.xs[k] + h,
                fl.loYs[k] + mLo[k] * h,
                fl.xs[k],
                fl.loYs[k]
              );
            }
            ctx.closePath();
            ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(71, 85, 105, 0.10)';
            ctx.fill();
          }
        }
        ctx.save();
        ctx.setLineDash([2, 4]);
        ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.62)' : 'rgba(71, 85, 105, 0.62)';
        ctx.lineWidth = 1.4;
        strokeDefinedSpline(surVals, d.surValid);
        ctx.restore();
      }

      // Anchor curve — amber dashed monotone spline
      if (base && base.entropy.length === n) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
        ctx.lineWidth = 1.6;
        strokeDefinedSpline(base.entropy, base.entropy.map(() => true));
        ctx.restore();
      }

      if (hasData) {
        // Area under the curve is only shaded when every scale is defined (that area is the CI).
        if (validIdx.length === n) {
          for (let i = 0; i < n; i++) {
            fl.xs[i] = mapX(i);
            fl.ys[i] = mapY(ent[i]);
          }
          const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          grad.addColorStop(0, `${color}${dark ? '3d' : '2c'}`);
          grad.addColorStop(0.75, `${color}${dark ? '12' : '0c'}`);
          grad.addColorStop(1, `${color}03`);
          ctx.beginPath();
          ctx.moveTo(fl.xs[0], padT + plotH);
          traceMonotoneSpline(ctx, fl.xs, fl.ys, n, true);
          ctx.lineTo(fl.xs[n - 1], padT + plotH);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }

        // Soft outer luminous glow + crisp inner crest
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = dark ? 0.18 : 0.11;
        ctx.lineWidth = 6;
        strokeDefinedSpline(ent, d.valid);
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2.25;
        strokeDefinedSpline(ent, d.valid);
        ctx.restore();

        for (let i = 0; i < n; i++) {
          const x = mapX(i);
          if (d.valid[i]) {
            ctx.beginPath();
            ctx.arc(x, mapY(ent[i]), 3.5, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
            ctx.lineWidth = 1.25;
            ctx.stroke();
          } else {
            // Undefined scale: hollow marker on the axis, never plotted as a value.
            const y = padT + plotH - 9;
            ctx.beginPath();
            ctx.arc(x, y, 3.5, 0, Math.PI * 2);
            ctx.strokeStyle = muted;
            ctx.lineWidth = 1.25;
            ctx.stroke();
            ctx.fillStyle = muted;
            ctx.font = '9px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(cp === LENS_COPY.INTUITIVE ? 'not yet' : 'n/a', x, y - 8);
          }
        }
      } else {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          d.beats < RESILIENCE_MIN_BEATS
            ? `Collecting clean beats (${d.beats}/${RESILIENCE_MIN_BEATS})`
            : `Collecting more beats (${d.beats} so far)`,
          padL + plotW / 2,
          padT + plotH / 2
        );
      }

      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('3.0', padL - 5, mapY(3) + 3);
      ctx.fillText('1.5', padL - 5, mapY(1.5) + 3);
      ctx.fillText('0.0', padL - 5, padT + plotH);
      ctx.textAlign = 'center';
      for (let i = 0; i < n; i++) ctx.fillText(cp === LENS_COPY.INTUITIVE ? `${i + 1}×` : `τ${i + 1}`, mapX(i), height - 7);
      ctx.textAlign = 'left';
      ctx.fillText(cp.curveTitle, padL + 2, padT - 6);
    }

    if (vm === 'SPLIT') {
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(splitX, padT);
      ctx.lineTo(splitX, height - padB);
      ctx.stroke();
    }

    if (vm !== 'CURVE') {
      const panelW = width - splitX;
      const cx = splitX + panelW / 2;
      const baseY = height - 18;
      const defined = d.ci !== null;
      // Noise-like rhythms have high entropy but no structure, so they do not grow the canopy.
      let entSum = 0;
      for (let i = 0; i < ent.length; i++) entSum += ent[i];
      const meanSe = defined && d.level !== 4 ? entSum / ent.length : 0;
      const normCi = Math.max(0.18, Math.min(1, meanSe / 1.8));
      const depthF = 2 + normCi * 4; // continuous depth so growth is gradual
      const fullDepth = Math.floor(depthF);
      const frac = depthF - fullDepth;
      const trunkLen = Math.min(height * 0.3, panelW * 0.25) * (0.75 + normCi * 0.3);
      const sway = sw && !frz ? Math.sin(elapsed * 0.6) * 0.03 : 0;
      const spread = 0.34 + normCi * 0.18;
      const branchColor = dark ? 'rgba(203, 213, 225, 0.7)' : 'rgba(51, 65, 85, 0.7)';
      const totalLevels = fullDepth + 1;

      const drawBranch = (x: number, y: number, len: number, angle: number, level: number) => {
        if (level > totalLevels || len < 3) return;
        const alpha = level === totalLevels ? frac : 1;
        if (alpha <= 0.02) return;
        const nx = x + Math.sin(angle) * len;
        const ny = y - Math.cos(angle) * len;
        const remaining = totalLevels - level + 1;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = remaining <= 2 ? color : branchColor;
        ctx.lineWidth = Math.max(0.9, remaining * 0.75);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        ctx.globalAlpha = 1;
        drawBranch(nx, ny, len * 0.72, angle - spread + sway, level + 1);
        drawBranch(nx, ny, len * 0.72, angle + spread + sway, level + 1);
      };
      drawBranch(cx, baseY, trunkLen, sway * 0.5, 1);

      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        defined ? `${cp.canopyTitle} · depth ${depthF.toFixed(1)}` : `${cp.canopyTitle} · waiting for 5 scales`,
        cx,
        padT - 6
      );
      ctx.textAlign = 'left';
    }
  }, []);

  const trendDrawRef = useRef({ log: logChrono, live: display.ci, band: personalBand, anchor, isDarkMode, statusColor });
  trendDrawRef.current = { log: logChrono, live: display.ci, band: personalBand, anchor, isDarkMode, statusColor };

  const handleTrendDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { log, live, band, anchor: base, isDarkMode: dark, statusColor: color } = trendDrawRef.current;
    ctx.clearRect(0, 0, width, height);
    const padL = 34;
    const padR = 14;
    const padT = 8;
    const padB = 8;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const vals = log.map(p => p.ci);
    if (live !== null) vals.push(live);
    if (band) vals.push(band.mean - band.sd, band.mean + band.sd);
    if (base) vals.push(base.ci);
    const lo = vals.length ? Math.max(0, Math.min(...vals) - 0.5) : 0;
    const hi = vals.length ? Math.max(...vals) + 0.5 : 10;
    const mapY = (v: number) => padT + plotH - ((v - lo) / Math.max(0.1, hi - lo)) * plotH;
    // Saved snapshots fill slots left to right; the last slot is reserved for the live value.
    const mapX = (i: number) => padL + (i / TREND_POINTS) * plotW;
    const muted = dark ? '#64748b' : '#94a3b8';

    if (band) {
      ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.10)' : 'rgba(13, 148, 136, 0.10)';
      const yTop = mapY(band.mean + band.sd);
      ctx.fillRect(padL, yTop, plotW, mapY(band.mean - band.sd) - yTop);
      ctx.strokeStyle = dark ? 'rgba(45, 212, 191, 0.35)' : 'rgba(13, 148, 136, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, mapY(band.mean));
      ctx.lineTo(padL + plotW, mapY(band.mean));
      ctx.stroke();
    }
    if (base) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, mapY(base.ci));
      ctx.lineTo(padL + plotW, mapY(base.ci));
      ctx.stroke();
      ctx.restore();
    }
    if (log.length > 0) {
      const lineColor = dark ? 'rgba(203, 213, 225, 0.75)' : 'rgba(51, 65, 85, 0.75)';
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      log.forEach((p, i) => (i === 0 ? ctx.moveTo(mapX(i), mapY(p.ci)) : ctx.lineTo(mapX(i), mapY(p.ci))));
      ctx.stroke();
      ctx.fillStyle = lineColor;
      log.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(mapX(i), mapY(p.ci), 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (live === null) {
      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Saved snapshots will appear here', padL + plotW / 2, padT + plotH / 2 + 3);
    }
    if (live !== null) {
      const x = padL + plotW;
      ctx.beginPath();
      ctx.arc(x, mapY(live), 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.fillStyle = muted;
    ctx.font = '9px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(hi.toFixed(1), padL - 6, padT + 6);
    ctx.fillText(lo.toFixed(1), padL - 6, padT + plotH);
    ctx.textAlign = 'left';
  };

  const toggleAnchor = () => {
    if (!anchor && display.ci === null) return;
    updateStored({
      ...stored,
      anchor: anchor ? null : { entropy: display.entropy.slice(), ci: display.ci as number, ts: Date.now() }
    });
  };

  const makeRecord = (auto: boolean): LogRecord => ({
    ts: Date.now(),
    ci: +(display.ci as number).toFixed(3),
    meanSe: +display.meanSe.toFixed(3),
    persistence: display.persistence !== null ? +display.persistence.toFixed(3) : null,
    beats: display.beats,
    ...(auto ? { auto: true } : {})
  });

  // Loggable = all five scales defined and the rhythm is not noise-like.
  const loggable = display.ci !== null && display.level !== 4;

  const logSnapshot = () => {
    if (!loggable) return;
    updateStored({ ...stored, log: [makeRecord(false), ...stored.log].slice(0, MAX_LOG) });
    if (canLogToMemory) {
      try {
        appendCoherenceSession({
          bpm: Math.round(bpm || 0),
          rmssd: Math.round(rmssd || 0),
          coherenceScore: Math.round(coherenceScore || 0),
          syntropyIndex: Math.round(syntropyIndex || 0),
          breathCadenceBpm: breathCadenceBpm || 6.0,
          note: `MSE Resilience · CI ${ciText} · slope vs surrogate ${persistenceText}${
            display.persistenceSig ? ' (p≤0.05)' : ''
          } · ${display.beats} beats`
        });
      } catch {
        /* coherence memory unavailable */
      }
    }
    setJustLogged(true);
  };

  // Silent background trend: one snapshot per 10 min once a full, clean window is available.
  useEffect(() => {
    if (!loggable || isFrozen || display.beats < 300) return;
    const lastTs = stored.log[0]?.ts ?? 0;
    if (Date.now() - lastTs < AUTO_LOG_MS) return;
    updateStored({ ...stored, log: [makeRecord(true), ...stored.log].slice(0, MAX_LOG) });
  }, [display.computedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearLog = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    updateStored({ ...stored, log: [] });
    setConfirmClear(false);
  };

  const isIntuitive = globalLens === 'INTUITIVE';
  const qualityLine = isIntuitive
    ? `${display.beats} clean beats · ${validCount} of 5 zoom levels ready`
    : `${display.beats} clean beats · ${display.artifactPct.toFixed(1)}% artifacts removed · ${validCount}/5 scales defined`;

  const coachingCue = (() => {
    if (calibrating) {
      if (isIntuitive) {
        return display.beats < RESILIENCE_MIN_BEATS
          ? 'Sit comfortably and breathe normally. This reading needs a few minutes of clean heartbeats.'
          : `${validCount} of 5 zoom levels are ready. The wider views need more heartbeats, so keep going; no score is shown until all five are solid.`;
      }
      return display.beats < RESILIENCE_MIN_BEATS
        ? `Collecting artifact-free beats for RCMSE (${display.beats}/${RESILIENCE_MIN_BEATS} minimum; window is 500).`
        : `${validCount}/5 scales have enough template matches (≥ ${RESILIENCE_MIN_MATCHES}). CI is withheld until all five are defined; undefined scales are not counted as zero.`;
    }
    if (display.level === 4) {
      return isIntuitive
        ? 'Your beats look scattered, with no pattern from one to the next. That usually means a loose sensor or movement. Sit still and check the strap.'
        : globalLens === 'FRONTIER'
          ? 'Beat-to-beat entropy matches the shuffled surrogates, so the scales are not exchanging information right now. High entropy without structure is noise, not complexity; check signal quality.'
          : `τ1 SampEn is not below the ${display.surrogateCount} shuffled surrogates (p > 0.05): variability is indistinguishable from uncorrelated noise, so CI ${ciText} is not interpreted as complexity. Check signal quality.`;
    }
    if (isIntuitive) {
      const vsNormal =
        zScore === null
          ? ''
          : zScore >= 0.5
            ? ' That is above your usual.'
            : zScore <= -0.5
              ? ' That is below your usual.'
              : ' That is right around your usual.';
      return display.level === 3
        ? `Your heartbeat stays rich whether we zoom in or out.${vsNormal}`
        : display.level === 2
          ? `Healthy flexibility across zoom levels.${vsNormal}`
          : `Your rhythm is very regular right now. That is expected during slow paced breathing and deep relaxation.${vsNormal}`;
    }
    const sigTxt = display.persistenceSig ? 'p ≤ 0.05' : 'n.s.';
    if (globalLens === 'FRONTIER') {
      return `Scale persistence ${persistenceText} per scale (${sigTxt}): ${
        display.persistenceSig
          ? 'entropy holds up across temporal horizons where shuffled beats decay, the signature of cross-scale memory.'
          : 'the curve falls with scale about as fast as shuffled beats, so cross-scale memory is weak right now.'
      }`;
    }
    const anchorTxt = deltaCi !== null ? ` Δ ${deltaCi >= 0 ? '+' : ''}${deltaCi.toFixed(2)} vs anchor.` : '';
    const zTxt =
      zScore !== null
        ? ` z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs personal log (n=${personalBand!.n}).`
        : '';
    return `RCMSE CI ${ciText} (mean SampEn ${display.meanSe.toFixed(2)}/scale); slope vs surrogate ${persistenceText}/scale (${sigTxt}).${anchorTxt}${zTxt}`;
  })();

  const continuous = !isFrozen && (swayOn || transitioning);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Heart Rhythm Resilience', empirical: 'Multi-Scale Entropy & Resilience' }}
      subtitle={isIntuitive ? `How rich your rhythm is, up close and zoomed out · ${statusLabel}${isFrozen ? ' · Paused' : ''}` : `Refined Composite MSE (τ1–τ5) · ${statusLabel}${isFrozen ? ' · Frozen' : ''}`}
      icon={<Sprout className="w-4 h-4 text-teal-400" />}
      headerContent={<HeaderStatusReadout label={copy.header} value={ciText} accentColor={statusColor} />}
      coachingCue={coachingCue}
      coachingPrefix="Resilience"
      coachingAccentColor={statusColor}
      haloAccentHex={statusColor}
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
            <ActionSegmentedControl<ViewMode>
              ariaLabel={isIntuitive ? 'What to show' : 'Resilience stage layout'}
              options={[
                { value: 'FUZZY_CSD', label: 'FuzzyEn 20 & CSD' },
                { value: 'SPLIT', label: isIntuitive ? 'Classic Split' : 'Classic RCMSE' },
                { value: 'CURVE', label: 'Curve' },
                { value: 'CANOPY', label: 'Canopy' }
              ]}
              value={viewMode}
              onChange={setViewMode}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionToggleButton
                active={!!anchor}
                onClick={toggleAnchor}
                icon={anchor ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={anchor ? (isIntuitive ? 'Clear reference' : 'Clear Anchor') : isIntuitive ? 'Keep as reference' : 'Anchor'}
                title="Save the current curve as a reference (kept across reloads)"
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!anchor && !loggable}
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={() => setIsFrozen(f => !f)}
                icon={isFrozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={swayOn}
                onClick={() => setSwayOn(v => !v)}
                icon={<Wind className="w-3.5 h-3.5" />}
                label="Sway"
                title="Gentle canopy sway (off by default)"
                accent="emerald"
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
          <CanvasStage
            mode={continuous ? 'continuous' : 'ondemand'}
            maxFps={60}
            redrawKey={`${viewMode}-${display.computedAt}-${anchor ? anchor.ts : 'none'}-${isFrozen}-${isDarkMode}-${globalLens}-${continuous}-${advancedComplexity?.fuzzyArea1to5 ?? 0}-${cimvaCsd?.windowsCount ?? 0}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Curve of how rich your rhythm is at each zoom level, and a tree that grows with it' : 'Multiscale Fuzzy Entropy, CIMVA Critical Slowing Down, and RCMSE resilience canopy'}
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5" style={{ background: statusColor }} /> Live
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 border-t border-dashed border-slate-400" />
            {isIntuitive ? 'Same beats, shuffled' : `Shuffled surrogates (n=${display.surrogateCount || RESILIENCE_SURROGATES}, min–max)`}
          </span>
          {anchor && (
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 border-t border-dashed border-amber-400" /> {isIntuitive ? 'Reference' : 'Anchor'}
            </span>
          )}
          <span className="ml-auto">{qualityLine}</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={copy.ci}
            value={ciText}
            sublabel={
              display.ci === null
                ? `${validCount}/5 ${isIntuitive ? 'zoom levels ready' : 'scales defined'}`
                : deltaCi !== null
                  ? isIntuitive
                    ? `${deltaCi >= 0 ? 'up' : 'down'} ${Math.abs(deltaCi).toFixed(2)} from reference`
                    : `Δ ${deltaCi >= 0 ? '+' : ''}${deltaCi.toFixed(2)} vs anchor`
                  : zScore !== null
                    ? isIntuitive
                      ? zScore >= 0.5
                        ? 'Above your usual'
                        : zScore <= -0.5
                          ? 'Below your usual'
                          : 'Around your usual'
                      : `z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs your log`
                    : copy.ciSub
            }
            tooltip={isIntuitive ? 'One score for how rich and varied your rhythm is at all five zoom levels. Shown once every level has enough beats.' : 'Sum of entropy over all five scales. Shown only when every scale has enough data.'}
            accentColor={statusColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.fine}
            value={display.valid[0] ? scale1.toFixed(2) : '—'}
            sublabel={display.valid[0] ? copy.fineSub : isIntuitive ? 'Needs more heartbeats' : 'Needs more beats'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.coarse}
            value={display.valid[4] ? scale5.toFixed(2) : '—'}
            sublabel={display.valid[4] ? (isIntuitive ? '5-beat averages' : 'τ5 coarse-grained') : 'Needs more beats'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.margin}
            value={persistenceText}
            sublabel={
              display.persistence === null
                ? display.ci === null
                  ? isIntuitive ? 'Needs all 5 zoom levels' : 'Needs all 5 scales'
                  : 'Needs more beats'
                : isIntuitive
                  ? display.persistenceSig
                    ? 'Clearly better than shuffled'
                    : 'About the same as shuffled'
                  : `${copy.marginSub} · ${display.persistenceSig ? 'p ≤ 0.05' : 'n.s.'}`
            }
            tooltip={isIntuitive ? 'Compares how well your rhythm stays rich when zoomed out against the same beats in random order. Higher means real structure.' : 'How much better entropy holds up from scale 1 to 5 than the same beats in shuffled order. Positive and significant means real cross-scale structure.'}
            accentColor={display.persistenceSig && (display.persistence ?? 0) > 0 ? '#2dd4bf' : undefined}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Pillar 3: Multiscale FuzzyEn, PD2, Hayano λ_25s, 1/f β & CIMVA Critical Slowing Down */}
        {(advancedComplexity?.ready || cimvaCsd?.ready) && (
          <div className="flex flex-col gap-2.5">
            {advancedComplexity?.fatTailBurstFlag && (
              <div
                className={`rounded-lg border px-3 py-1.5 text-[11px] ${
                  isDarkMode ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <strong>Hayano Fat-Tail Burst Detected (λ₂₅ₛ = {advancedComplexity.nonGaussianityLambda25.toFixed(2)}):</strong>{' '}
                Leptokurtic intermittent heart-rate surges detected — non-Gaussian bursts increase sympathetic stress load.
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
              <MetricReadout
                label="FuzzyEn Area 1–5 / 6–20"
                value={
                  advancedComplexity?.ready
                    ? `${advancedComplexity.fuzzyArea1to5.toFixed(1)} / ${advancedComplexity.fuzzyArea6to20.toFixed(1)}`
                    : '--'
                }
                sublabel="20-scale fuzzy entropy"
                accentColor="#2dd4bf"
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="Skinner–Vybiral PD2"
                value={advancedComplexity?.ready ? advancedComplexity.pd2Median.toFixed(2) : '--'}
                sublabel={
                  advancedComplexity?.ready
                    ? `range ${advancedComplexity.pd2Min.toFixed(1)}–${advancedComplexity.pd2Max.toFixed(1)}`
                    : 'point correlation dim'
                }
                accentColor="#38bdf8"
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="Hayano λ₂₅ₛ"
                value={advancedComplexity?.ready ? advancedComplexity.nonGaussianityLambda25.toFixed(2) : '--'}
                sublabel={advancedComplexity?.fatTailBurstFlag ? 'fat-tail bursts active' : 'Gaussian / smooth'}
                accentColor={advancedComplexity?.fatTailBurstFlag ? '#fbbf24' : '#94a3b8'}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="1/f Slope β (Criticality)"
                value={advancedComplexity?.ready ? advancedComplexity.spectralSlopeBeta.toFixed(2) : '--'}
                sublabel={
                  advancedComplexity?.criticalityRegime === 'PINK_CRITICAL'
                    ? 'Pink Critical (≈ −1.0)'
                    : advancedComplexity?.criticalityRegime === 'BROWN_RIGID'
                      ? 'Brown Rigid (< −1.5)'
                      : advancedComplexity?.criticalityRegime === 'WHITE_ERRATIC'
                        ? 'White Erratic (> −0.5)'
                        : 'calibrating'
                }
                accentColor={
                  advancedComplexity?.criticalityRegime === 'PINK_CRITICAL'
                    ? '#2dd4bf'
                    : advancedComplexity?.criticalityRegime === 'BROWN_RIGID'
                      ? '#fbbf24'
                      : '#a78bfa'
                }
                isDarkMode={isDarkMode}
              />
            </div>

            {cimvaCsd && (
              <div
                className={`rounded-xl border p-2.5 flex flex-col gap-2 ${
                  isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-300">
                    CIMVA Rolling Engine (10m / 2m) &amp; Critical Slowing Down ·{' '}
                    <span
                      className={
                        cimvaCsd.csdRiskLevel === 'TIPPING_RISK'
                          ? 'text-rose-400'
                          : cimvaCsd.csdRiskLevel === 'EARLY_WARNING'
                            ? 'text-amber-400'
                            : 'text-teal-400'
                      }
                    >
                      {cimvaCsd.csdRiskLevel.replace(/_/g, ' ')}
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {onCaptureCimvaBaseline && (
                      <button
                        type="button"
                        onClick={onCaptureCimvaBaseline}
                        className={`px-2 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                          isDarkMode
                            ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-teal-500/60'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {cimvaBaseline ? 'Update CIMVA Baseline' : 'Capture CIMVA Baseline'}
                      </button>
                    )}
                    {cimvaBaseline && onClearCimvaBaseline && (
                      <button
                        type="button"
                        onClick={onClearCimvaBaseline}
                        className="px-2 py-0.5 rounded border border-slate-700 text-[10px] text-slate-400 hover:text-rose-400 whitespace-nowrap shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                  <div>
                    <span className="text-slate-500 block text-[10px]">Lag-1 AC</span>
                    <span className="text-slate-200">
                      {cimvaCsd.ready ? cimvaCsd.lag1Autocorr.toFixed(2) : '--'}
                      {cimvaCsd.personalAcDeltaPct !== null ? ` (${cimvaCsd.personalAcDeltaPct >= 0 ? '+' : ''}${cimvaCsd.personalAcDeltaPct.toFixed(0)}%)` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Var / Skew Shift</span>
                    <span className="text-slate-200">
                      {cimvaCsd.ready ? `${cimvaCsd.varianceShiftPct >= 0 ? '+' : ''}${cimvaCsd.varianceShiftPct.toFixed(0)}% · ${cimvaCsd.skewnessShift.toFixed(2)}` : '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Flickering</span>
                    <span className="text-slate-200">{cimvaCsd.ready ? cimvaCsd.flickeringIndex.toFixed(2) : '--'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Weber RMSSD 35.5ms</span>
                    <span className={cimvaCsd.weberFastRecovery ? 'text-teal-400' : 'text-amber-400'}>
                      {cimvaCsd.ready ? (cimvaCsd.weberFastRecovery ? 'Fast Recovery' : 'Slow Recovery') : '--'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div
          className={`rounded-xl border p-2.5 flex flex-col gap-2 ${
            isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="text-[11px] font-medium text-slate-400">
              {isIntuitive ? 'Your history' : 'Saved CI trend'}
              <span className="ml-2 font-mono text-slate-500">
                {personalBand
                  ? isIntuitive
                    ? `shaded = your usual range (${personalBand.n} snapshots)`
                    : `band = mean ±1σ (${personalBand.mean.toFixed(2)} ± ${personalBand.sd.toFixed(2)}, n=${personalBand.n})`
                  : isIntuitive
                    ? `your usual range shows after ${MIN_BAND_N} saves (${stored.log.length} so far)`
                    : `usual-range band appears after ${MIN_BAND_N} snapshots (${stored.log.length} so far)`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <ActionToggleButton
                active={justLogged}
                onClick={logSnapshot}
                icon={justLogged ? <Check className="w-3.5 h-3.5" /> : <NotebookPen className="w-3.5 h-3.5" />}
                label={justLogged ? (isIntuitive ? 'Saved' : 'Logged') : isIntuitive ? 'Save now' : canLogToMemory ? 'Log to Memory' : 'Log Snapshot'}
                title={
                  canLogToMemory
                    ? 'Save to your resilience trend and to Coherence Memory'
                    : 'Save to your resilience trend'
                }
                accent="emerald"
                isDarkMode={isDarkMode}
                disabled={!loggable}
              />
              <ActionToggleButton
                active={confirmClear}
                onClick={clearLog}
                icon={<Trash2 className="w-3.5 h-3.5" />}
                label={confirmClear ? (isIntuitive ? 'Tap again to clear' : 'Confirm Clear') : isIntuitive ? `Clear history (${stored.log.length})` : `Clear Log (${stored.log.length})`}
                accent="rose"
                isDarkMode={isDarkMode}
                disabled={stored.log.length === 0}
              />
            </div>
          </div>
          <div className="w-full h-16">
            <CanvasStage
              mode="ondemand"
              redrawKey={`${stored.log.length}-${stored.log[0]?.ts ?? 0}-${display.computedAt}-${anchor ? anchor.ts : 'none'}-${isDarkMode}-${statusColor}`}
              onDraw={handleTrendDraw}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Your saved resilience scores with your usual range' : 'Saved complexity index snapshots with personal baseline band and live value'}
            />
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Multiscale FuzzyEn (τ1–20), PD2, Hayano λ₂₅ₛ & CIMVA Critical Slowing Down"
          classicalBody="Replacing rigid Heaviside cutoffs with continuous exponential fuzzy membership (FuzzyEn across 20 scales, Area 1–5 short vs Area 6–20 long) stabilizes complexity on short recordings. Skinner & Vybiral's PD2 tracks non-stationary dimensionality, Hayano's λ₂₅ₛ detects leptokurtic fat-tail bursts, and 1/f spectral slope β monitors healthy pink criticality (≈ −1). Inside Ahmad & Seely's rolling CIMVA engine (10m window, 2m step), rising lag-1 autocorrelation, variance/skewness shifts, flickering, and Weber's 35.5 ms RMSSD recovery split flag Critical Slowing Down before tipping points."
          classicalFormula="FuzzyEn(τ1..20) · PD2 · λ₂₅ₛ (fat-tail) · 1/f β ≈ −1.0 · CIMVA CSD (Lag-1 AC, Var, Skew, Weber 35.5ms)"
          frontierTitle="Edge-of-Chaos Pink Criticality & Adaptive Branching"
          frontierBody="Healthy living systems operate near a 1/f pink critical boundary — neither frozen into brown rigidity nor dissolved into white noise. Critical Slowing Down captures the loss of elastic resilience before a physiological state transition occurs."
          frontierCitation="Costa (2002) · Wu (2014) · Skinner & Vybiral · Hayano (2011) · Ahmad & Seely (2009) · Weber (2010)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
