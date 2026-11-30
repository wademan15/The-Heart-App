import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Brain, Bookmark, X, Play, Square, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionRangeControl,
  ActionToggleButton,
  ActionSegmentedControl
} from '../shared/ModuleTemplatePrimitives';

interface NeuroCapacitanceModuleProps {
  id: string;
  index: number;
  /** Legacy worker capacitance (HF/1000 × motion). Used only as a fallback before RMSSD arrives. */
  capacitance: number;
  state: string;
  /** Beat-to-beat RMSSD in ms. */
  rmssd?: number;
  /** HF normalized units (0–100). */
  hfNu?: number;
  /** Spectral coherence score (0–100). */
  coherenceScore?: number;
  /** Accelerometer kinetic energy (g, per-sample delta magnitude). */
  motion?: number;
  /** Live respiratory rate (breaths/min) to guard against slow-breathing RSA inflation. */
  respRate?: number;
  /** Live torso tilt angle (deg) from Polar H10 ACC for orthostatic posture compensation. */
  postureAngle?: number;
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

// ─── Constants ────────────────────────────────────────────────────────────
const SAMPLE_MS = 1000; // index sampled at 1 Hz
const SMOOTH_TAU_S = 10; // ~10 s exponential smoothing
const HISTORY_LEN = 300; // 5 min trace
const BASELINE_MIN = 30; // samples before personal baseline is trusted
const CALIBRATION_MIN = 15; // valid samples before index is shown
const MOTION_WINDOW = 10; // seconds of motion used for the median penalty
const TREND_WINDOW = 60; // seconds used for draining/recharging slope
const TREND_THRESHOLD = 3; // %/min

const STORAGE_KEY = 'heart.neuro.v2';

type TestPhase = 'idle' | 'rest' | 'task' | 'recovery';
type TaskMode = 'STROOP' | 'MATH';
const PHASE_DURATIONS: Record<Exclude<TestPhase, 'idle'>, number> = { rest: 60, task: 90, recovery: 90 };

interface LoadTestResult {
  ts: number;
  restMean: number;
  taskMin: number;
  drop: number;
  halfRecoverySec: number | null;
  taskMode?: TaskMode;
  accuracyPct?: number;
  meanRtMs?: number;
  trials?: number;
}

const STROOP_COLORS = [
  { id: 'RED', label: 'RED', hex: '#f43f5e' },
  { id: 'BLUE', label: 'BLUE', hex: '#38bdf8' },
  { id: 'GREEN', label: 'GREEN', hex: '#34d399' },
  { id: 'AMBER', label: 'AMBER', hex: '#fbbf24' }
] as const;

interface DrillPrompt {
  mode: TaskMode;
  text: string;
  inkHex?: string;
  answer: string;
  options: { id: string; label: string; hex?: string }[];
  issuedAt: number;
}

function makeStroopPrompt(): DrillPrompt {
  const wordIdx = Math.floor(Math.random() * STROOP_COLORS.length);
  let inkIdx = Math.floor(Math.random() * (STROOP_COLORS.length - 1));
  if (inkIdx >= wordIdx) inkIdx += 1; // always incongruent
  return {
    mode: 'STROOP',
    text: STROOP_COLORS[wordIdx].label,
    inkHex: STROOP_COLORS[inkIdx].hex,
    answer: STROOP_COLORS[inkIdx].id,
    options: STROOP_COLORS.map(c => ({ id: c.id, label: c.label, hex: c.hex })),
    issuedAt: performance.now()
  };
}

function makeMathPrompt(): DrillPrompt {
  const a = 32 + Math.floor(Math.random() * 64);
  const b = 7 + Math.floor(Math.random() * 19);
  const ans = a - b;
  const set = new Set<number>([ans]);
  const offsets = [-10, -3, -2, -1, 1, 2, 3, 10];
  while (set.size < 4) {
    const off = offsets[Math.floor(Math.random() * offsets.length)];
    const cand = ans + off;
    if (cand > 0) set.add(cand);
  }
  const opts = Array.from(set)
    .sort(() => Math.random() - 0.5)
    .map(n => ({ id: String(n), label: String(n) }));
  return {
    mode: 'MATH',
    text: `${a} − ${b} = ?`,
    answer: String(ans),
    options: opts,
    issuedAt: performance.now()
  };
}

interface PersistedState {
  gate: number;
  anchor: number | null;
  /** Long-term personal ln(RMSSD) baseline (EMA across sessions). */
  lnRmssdMean: number | null;
  lnRmssdSd: number | null;
  tests: LoadTestResult[];
}

const DEFAULT_PERSISTED: PersistedState = { gate: 65, anchor: null, lnRmssdMean: null, lnRmssdSd: null, tests: [] };

const loadPersisted = (): PersistedState => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PERSISTED,
      ...parsed,
      tests: Array.isArray(parsed?.tests) ? parsed.tests.slice(-20) : []
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
};

const savePersisted = (s: PersistedState) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: per-viewer convenience only */
  }
};

const safe = (n: number | undefined, fb = 0) => (typeof n === 'number' && Number.isFinite(n) ? n : fb);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const sd = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1));
};
const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
/** Least-squares slope in units per sample. */
const slope = (a: number[]) => {
  const n = a.length;
  if (n < 5) return 0;
  const mx = (n - 1) / 2;
  const my = mean(a);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (a[i] - my);
    den += (i - mx) * (i - mx);
  }
  return den > 0 ? num / den : 0;
};

/**
 * Neuro-cardiac capacitance index (0–100).
 *  · 45% absolute vagal tone: ln(RMSSD) mapped 2.3 (≈10 ms) → 0 … 4.5 (≈90 ms) → 100
 *  · 25% relative vagal tone: z-score of ln(RMSSD) vs personal baseline (±2σ → 0…100)
 *  · 20% HFnu (respiratory vagal share)
 *  · 10% spectral coherence
 *  × motion factor: median kinetic energy over 10 s; still = 1.0, heavy movement floors at 0.6
 *  × respiration adjustment: guards against slow-paced breathing (< 8.5 br/min) masking cognitive load
 *  × posture adjustment: mild orthostatic tilt compensation when leaning/standing (> 22° tilt)
 */
const computeRawIndex = (
  lnR: number,
  baseMean: number | null,
  baseSd: number | null,
  hfNu: number,
  coherence: number,
  motionMedian: number,
  respRate: number,
  postureAngle: number
) => {
  const absVagal = clamp(((lnR - 2.3) / (4.5 - 2.3)) * 100, 0, 100);
  const z = baseMean !== null && baseSd !== null && baseSd > 0.02 ? clamp((lnR - baseMean) / baseSd, -2, 2) : 0;
  const relVagal = 50 + z * 25;
  const hf = clamp(hfNu, 0, 100);
  const coh = clamp(coherence, 0, 100);
  const motionFactor = clamp(1 - Math.max(0, motionMedian - 0.02) * 4, 0.6, 1);
  // Slow breathing (< 8.5 br/min) elevates RSA mechanically; temper up to −14% so cognitive load isn't hidden
  const respFactor =
    respRate > 2 && respRate < 8.5
      ? clamp(1 - ((8.5 - respRate) / 5.5) * 0.14, 0.86, 1.0)
      : 1.0;
  // Upright / leaning orthostatic tilt (> 22 deg) slightly lowers resting vagal amplitude; apply mild compensation
  const tiltDeg = Math.abs(postureAngle || 0);
  const postureFactor = tiltDeg > 22 ? clamp(1 + Math.min(0.08, (tiltDeg - 22) / 300), 1.0, 1.08) : 1.0;

  return {
    value: clamp(
      (0.45 * absVagal + 0.25 * relVagal + 0.2 * hf + 0.1 * coh) * motionFactor * respFactor * postureFactor,
      0,
      100
    ),
    z,
    motionFactor,
    respFactor,
    postureFactor
  };
};

export const NeuroCapacitanceModule: React.FC<NeuroCapacitanceModuleProps> = ({
  id,
  index,
  capacitance,
  rmssd,
  hfNu,
  coherenceScore,
  motion,
  respRate = 0,
  postureAngle = 0,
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
  const lens = globalLens === 'INTUITIVE' ? 'INTUITIVE' : globalLens === 'FRONTIER' ? 'FRONTIER' : 'EMPIRICAL';

  const [persisted, setPersisted] = useState<PersistedState>(() => loadPersisted());
  const updatePersisted = useCallback((patch: Partial<PersistedState>) => {
    setPersisted(prev => {
      const next = { ...prev, ...patch };
      savePersisted(next);
      return next;
    });
  }, []);
  const reserveGate = persisted.gate;
  const baselineAnchor = persisted.anchor;

  // Latest inputs, read by the 1 Hz sampler without re-subscribing.
  const inputsRef = useRef({ rmssd, hfNu, coherenceScore, motion, capacitance, respRate, postureAngle });
  inputsRef.current = { rmssd, hfNu, coherenceScore, motion, capacitance, respRate, postureAngle };

  // Rolling buffers (refs so the sampler doesn't trigger re-renders on every push).
  const lnBufRef = useRef<number[]>([]);
  const motionBufRef = useRef<number[]>([]);
  const historyRef = useRef<number[]>([]);
  const smoothRef = useRef<number | null>(null);
  const validCountRef = useRef(0);
  const persistedRef = useRef(persisted);
  persistedRef.current = persisted;

  const [index01, setIndex01] = useState<number | null>(null);
  const [zScore, setZScore] = useState(0);
  const [motionFactor, setMotionFactor] = useState(1);
  const [respFactor, setRespFactor] = useState(1);
  const [postureFactor, setPostureFactor] = useState(1);
  const [trendPerMin, setTrendPerMin] = useState(0);
  const [baselineBand, setBaselineBand] = useState<{ mean: number; sd: number } | null>(null);

  // Cognitive Load Test + Interactive Drill state
  const [testPhase, setTestPhase] = useState<TestPhase>('idle');
  const [taskMode, setTaskMode] = useState<TaskMode>('STROOP');
  const [phaseElapsed, setPhaseElapsed] = useState(0);
  const [drillPrompt, setDrillPrompt] = useState<DrillPrompt>(() => makeStroopPrompt());
  const [drillStats, setDrillStats] = useState({ correct: 0, total: 0, streak: 0, rtSumMs: 0, lastOk: null as boolean | null });
  const drillStatsRef = useRef(drillStats);
  drillStatsRef.current = drillStats;
  const taskModeRef = useRef<TaskMode>(taskMode);
  taskModeRef.current = taskMode;

  const testRef = useRef<{ rest: number[]; task: number[]; recovery: number[] }>({ rest: [], task: [], recovery: [] });
  const testPhaseRef = useRef<TestPhase>('idle');
  const phaseElapsedRef = useRef(0);
  testPhaseRef.current = testPhase;

  const nextDrillPrompt = useCallback((m: TaskMode) => {
    setDrillPrompt(m === 'STROOP' ? makeStroopPrompt() : makeMathPrompt());
  }, []);

  useEffect(() => {
    if (testPhase === 'task') {
      setDrillStats({ correct: 0, total: 0, streak: 0, rtSumMs: 0, lastOk: null });
      nextDrillPrompt(taskModeRef.current);
    }
  }, [testPhase, nextDrillPrompt]);

  const answerDrill = (choiceId: string) => {
    if (testPhase !== 'task') return;
    const rt = Math.max(120, Math.min(8000, performance.now() - drillPrompt.issuedAt));
    const ok = choiceId === drillPrompt.answer;
    setDrillStats(prev => ({
      correct: prev.correct + (ok ? 1 : 0),
      total: prev.total + 1,
      streak: ok ? prev.streak + 1 : 0,
      rtSumMs: prev.rtSumMs + rt,
      lastOk: ok
    }));
    nextDrillPrompt(taskMode);
  };

  const finishTest = useCallback(() => {
    const { rest, task, recovery } = testRef.current;
    const restMean = mean(rest.slice(-30));
    const taskMin = task.length ? Math.min(...task) : restMean;
    const drop = Math.max(0, restMean - taskMin);
    let halfRecoverySec: number | null = null;
    if (drop > 1) {
      const target = taskMin + drop / 2;
      const hit = recovery.findIndex(v => v >= target);
      halfRecoverySec = hit >= 0 ? hit + 1 : null;
    } else {
      halfRecoverySec = 0;
    }
    const ds = drillStatsRef.current;
    const result: LoadTestResult = {
      ts: Date.now(),
      restMean: Math.round(restMean),
      taskMin: Math.round(taskMin),
      drop: Math.round(drop),
      halfRecoverySec,
      taskMode: taskModeRef.current,
      trials: ds.total,
      accuracyPct: ds.total > 0 ? Math.round((ds.correct / ds.total) * 100) : undefined,
      meanRtMs: ds.total > 0 ? Math.round(ds.rtSumMs / ds.total) : undefined
    };
    updatePersisted({ tests: [...persistedRef.current.tests, result].slice(-20) });
    setTestPhase('idle');
    setPhaseElapsed(0);
  }, [updatePersisted]);

  // ─── 1 Hz sampler ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!isPowered) return;
    const alpha = 1 - Math.exp(-SAMPLE_MS / 1000 / SMOOTH_TAU_S);
    let lastBaselineSave = Date.now();

    const tick = () => {
      const inp = inputsRef.current;
      const r = safe(inp.rmssd);
      motionBufRef.current.push(Math.abs(safe(inp.motion)));
      if (motionBufRef.current.length > MOTION_WINDOW) motionBufRef.current.shift();

      if (r > 1 && r < 400) {
        const lnR = Math.log(r);
        lnBufRef.current.push(lnR);
        if (lnBufRef.current.length > HISTORY_LEN) lnBufRef.current.shift();
        validCountRef.current += 1;

        // Personal baseline: blend session window with persisted long-term baseline.
        const p = persistedRef.current;
        const sessMean = mean(lnBufRef.current);
        const sessSd = sd(lnBufRef.current);
        let baseMean: number | null = p.lnRmssdMean;
        let baseSd: number | null = p.lnRmssdSd;
        if (lnBufRef.current.length >= BASELINE_MIN) {
          baseMean = baseMean === null ? sessMean : 0.7 * baseMean + 0.3 * sessMean;
          baseSd = baseSd === null ? Math.max(0.1, sessSd) : 0.7 * baseSd + 0.3 * Math.max(0.1, sessSd);
        }

        const raw = computeRawIndex(
          lnR,
          baseMean,
          baseSd,
          safe(inp.hfNu),
          safe(inp.coherenceScore),
          median(motionBufRef.current),
          safe(inp.respRate),
          safe(inp.postureAngle)
        );
        smoothRef.current = smoothRef.current === null ? raw.value : smoothRef.current + alpha * (raw.value - smoothRef.current);
        const v = smoothRef.current;

        if (validCountRef.current >= CALIBRATION_MIN) {
          historyRef.current.push(v);
          if (historyRef.current.length > HISTORY_LEN) historyRef.current.shift();
          setIndex01(v);
          setZScore(raw.z);
          setMotionFactor(raw.motionFactor);
          setRespFactor(raw.respFactor);
          setPostureFactor(raw.postureFactor);
          const recent = historyRef.current.slice(-TREND_WINDOW);
          setTrendPerMin(recent.length >= 30 ? slope(recent) * 60 : 0);
          if (historyRef.current.length >= BASELINE_MIN) {
            setBaselineBand({ mean: mean(historyRef.current), sd: sd(historyRef.current) });
          }

          const ph = testPhaseRef.current;
          if (ph !== 'idle') testRef.current[ph].push(v);
        }

        // Fold the session into the long-term baseline at most once a minute.
        if (lnBufRef.current.length >= BASELINE_MIN && Date.now() - lastBaselineSave > 60000) {
          lastBaselineSave = Date.now();
          const newMean = p.lnRmssdMean === null ? sessMean : 0.9 * p.lnRmssdMean + 0.1 * sessMean;
          const newSd = p.lnRmssdSd === null ? Math.max(0.1, sessSd) : 0.9 * p.lnRmssdSd + 0.1 * Math.max(0.1, sessSd);
          updatePersisted({ lnRmssdMean: newMean, lnRmssdSd: newSd });
        }
      }

      // Advance load-test clock.
      const ph = testPhaseRef.current;
      if (ph !== 'idle') {
        const next = phaseElapsedRef.current + 1;
        if (next >= PHASE_DURATIONS[ph]) {
          phaseElapsedRef.current = 0;
          setPhaseElapsed(0);
          if (ph === 'rest') setTestPhase('task');
          else if (ph === 'task') setTestPhase('recovery');
          else finishTest();
        } else {
          phaseElapsedRef.current = next;
          setPhaseElapsed(next);
        }
      }
    };

    const handle = window.setInterval(tick, SAMPLE_MS);
    return () => window.clearInterval(handle);
  }, [isPowered, updatePersisted, finishTest]);

  const calibrating = index01 === null;
  const cap = calibrating ? 0 : clamp(index01!, 0, 100);
  const lowGate = reserveGate * 0.6;
  const tier: 'HIGH' | 'MID' | 'LOW' = cap >= reserveGate ? 'HIGH' : cap >= lowGate ? 'MID' : 'LOW';
  const color = calibrating ? '#64748b' : tier === 'HIGH' ? '#2dd4bf' : tier === 'MID' ? '#fbbf24' : '#f43f5e';

  const TIER_LABELS = {
    INTUITIVE: { HIGH: 'Plenty in the tank', MID: 'Working hard', LOW: 'Running low' },
    EMPIRICAL: { HIGH: 'High Vagal Reserve', MID: 'Active Executive Load', LOW: 'Depleted Reserve' },
    FRONTIER: { HIGH: 'Charged Field', MID: 'Discharging', LOW: 'Field Collapse' }
  } as const;
  const STATE_WORDS = { HIGH: 'FLOW', MID: 'FOCUSED', LOW: 'OVERLOAD' } as const;
  const loadLabel = calibrating ? (lens === 'INTUITIVE' ? 'Getting ready…' : 'Calibrating…') : TIER_LABELS[lens][tier];
  const stateWord = calibrating ? '—' : STATE_WORDS[tier];

  const trendDir: 'up' | 'down' | 'flat' =
    trendPerMin > TREND_THRESHOLD ? 'up' : trendPerMin < -TREND_THRESHOLD ? 'down' : 'flat';
  const trendLabel =
    lens === 'INTUITIVE'
      ? trendDir === 'up' ? 'Refilling' : trendDir === 'down' ? 'Draining' : 'Steady'
      : trendDir === 'up' ? 'Recharging' : trendDir === 'down' ? 'Draining' : 'Stable';

  // ─── Canvas ────────────────────────────────────────────────────────────
  const drawRef = useRef({ cap, color, reserveGate, baselineAnchor, isDarkMode, calibrating, baselineBand, plain: lens === 'INTUITIVE' });
  drawRef.current = { cap, color, reserveGate, baselineAnchor, isDarkMode, calibrating, baselineBand, plain: lens === 'INTUITIVE' };
  const displayRef = useRef(0);

  const handleDraw = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { cap: pct, color: col, reserveGate: gate, baselineAnchor: anchor, isDarkMode: dark, calibrating: cal, baselineBand: band } =
      drawRef.current;
    ctx.clearRect(0, 0, width, height);

    // Calm ease toward the target (≈1.5 s time constant): no jumps.
    const k = 1 - Math.exp(-safe(dt, 0.033) / 1.5);
    displayRef.current += (pct - displayRef.current) * k;
    const shown = displayRef.current;

    const gaugeH = height * 0.62;
    const cx = width / 2;
    const cy = gaugeH - 4;
    const radius = Math.max(20, Math.min(width * 0.3, gaugeH * 0.78));
    const angleOf = (p: number) => Math.PI + Math.PI * (clamp(p, 0, 100) / 100);
    const muted = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)';
    const textDim = dark ? '#94a3b8' : '#475569';

    // Track
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, Math.PI * 2);
    ctx.strokeStyle = muted;
    ctx.lineWidth = 10;
    ctx.stroke();

    // Personal baseline band (session mean ± 1σ)
    if (band && !cal) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 11, angleOf(band.mean - band.sd), angleOf(band.mean + band.sd));
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(71, 85, 105, 0.3)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // Active arc
    if (!cal && shown > 0.5) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI, angleOf(shown));
      ctx.strokeStyle = col;
      ctx.lineWidth = 10;
      ctx.stroke();
    }

    const notch = (p: number, stroke: string, w: number, len: number) => {
      const a = angleOf(p);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (radius - len), cy + Math.sin(a) * (radius - len));
      ctx.lineTo(cx + Math.cos(a) * (radius + len), cy + Math.sin(a) * (radius + len));
      ctx.stroke();
    };
    notch(gate, dark ? 'rgba(248, 250, 252, 0.8)' : 'rgba(15, 23, 42, 0.75)', 2, 8);
    if (anchor !== null) notch(anchor, '#fbbf24', 2.5, 10);

    ctx.lineCap = 'butt';
    ctx.fillStyle = textDim;
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('0', cx - radius, cy + 14);
    ctx.fillText('100', cx + radius, cy + 14);

    ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(cal ? '…' : `${Math.round(shown)}`, cx, cy - 14);
    ctx.fillStyle = cal ? textDim : col;
    ctx.font = '10px monospace';
    ctx.fillText(drawRef.current.plain ? (cal ? 'GETTING READY' : 'BATTERY') : cal ? 'CALIBRATING' : 'CAPACITANCE', cx, cy + 2);

    // ─── 5-minute reserve trace ───
    const top = gaugeH + 14;
    const bottom = height - 8;
    const left = 10;
    const right = width - 10;
    const h = bottom - top;
    if (h < 16) return;
    const yOf = (p: number) => bottom - (clamp(p, 0, 100) / 100) * h;

    ctx.strokeStyle = muted;
    ctx.lineWidth = 1;
    ctx.strokeRect(left, top, right - left, h);

    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = dark ? 'rgba(248, 250, 252, 0.35)' : 'rgba(15, 23, 42, 0.35)';
    ctx.beginPath();
    ctx.moveTo(left, yOf(gate));
    ctx.lineTo(right, yOf(gate));
    ctx.stroke();
    ctx.setLineDash([]);

    const hist = historyRef.current;
    if (hist.length >= 2) {
      const step = (right - left) / (HISTORY_LEN - 1);
      const x0 = right - (hist.length - 1) * step;
      ctx.beginPath();
      hist.forEach((v, i) => {
        const x = x0 + i * step;
        const y = yOf(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = textDim;
    ctx.font = '9px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(drawRef.current.plain ? '5 min ago' : '−5 min', left + 4, top + 11);
    ctx.textAlign = 'right';
    ctx.fillText('now', right - 4, top + 11);
    ctx.textAlign = 'left';
  };

  // ─── Copy ──────────────────────────────────────────────────────────────
  const deltaCap = baselineAnchor !== null && !calibrating ? Math.round(cap - baselineAnchor) : null;
  const lastTest = persisted.tests.length ? persisted.tests[persisted.tests.length - 1] : null;

  let coachingCue: string;
  if (testPhase === 'rest') {
    coachingCue = 'Load test, part 1: sit still and breathe normally. Measuring your resting reserve.';
  } else if (testPhase === 'task') {
    coachingCue =
      taskMode === 'STROOP'
        ? 'Load test, part 2 (Stroop): tap the INK COLOR of each word as fast and accurately as you can — ignore the written word.'
        : 'Load test, part 2 (Mental Math): solve each subtraction prompt as quickly and accurately as you can.';
  } else if (testPhase === 'recovery') {
    coachingCue = 'Load test, part 3: stop the drill. Slow, easy exhales. Measuring how fast your reserve rebounds.';
  } else if (calibrating) {
    coachingCue = lens === 'INTUITIVE' ? 'Getting ready. Sit still for about 15 seconds.' : 'Calibrating. Sit still for about 15 seconds while beat-to-beat data builds up.';
  } else if (deltaCap !== null) {
    const verb = deltaCap >= 5 ? 'expanding' : deltaCap <= -5 ? 'drawing down' : 'holding near';
    coachingCue =
      lens === 'INTUITIVE'
        ? `You're ${deltaCap >= 0 ? '+' : ''}${deltaCap} vs your saved mark of ${Math.round(baselineAnchor!)}. Your reserve is ${verb === 'holding near' ? 'holding steady' : verb === 'expanding' ? 'growing' : 'being used up'}.`
        : `Reserve Δ ${deltaCap >= 0 ? '+' : ''}${deltaCap} vs ${Math.round(baselineAnchor!)} anchor: vagal capacitance ${verb} the anchor.`;
  } else if (tier === 'HIGH') {
    coachingCue =
      lens === 'INTUITIVE'
        ? `Battery ${Math.round(cap)}, above your low line of ${reserveGate}. Plenty left for focused work.`
        : `Index ${Math.round(cap)} ≥ gate ${reserveGate} (ln RMSSD z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)}): preserved prefrontal-vagal headroom.`;
  } else {
    coachingCue =
      lens === 'INTUITIVE'
        ? `Battery ${Math.round(cap)}, below your low line of ${reserveGate}. Two minutes of slow out-breaths helps top it back up.`
        : `Index ${Math.round(cap)} < gate ${reserveGate} (ln RMSSD z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)}): vagal withdrawal under load. Try 2 min resonance breathing.`;
  }

  const startTest = () => {
    testRef.current = { rest: [], task: [], recovery: [] };
    phaseElapsedRef.current = 0;
    setPhaseElapsed(0);
    setDrillStats({ correct: 0, total: 0, streak: 0, rtSumMs: 0, lastOk: null });
    setTestPhase('rest');
  };
  const cancelTest = () => {
    phaseElapsedRef.current = 0;
    setTestPhase('idle');
    setPhaseElapsed(0);
  };

  const phaseLabel = {
    idle: '',
    rest: 'Rest',
    task: taskMode === 'STROOP' ? 'Stroop Color-Word' : 'Mental Math',
    recovery: 'Recovery'
  }[testPhase];
  const phaseDur = testPhase === 'idle' ? 1 : PHASE_DURATIONS[testPhase];
  const phaseRemaining = Math.max(0, phaseDur - phaseElapsed);

  const labels =
    lens === 'INTUITIVE'
      ? { header: 'RESERVE', kpi1: 'Mental Reserve', kpi2: 'Right Now', kpi3: 'Direction', kpi4: 'Bounce-back' }
      : lens === 'FRONTIER'
        ? { header: 'FIELD', kpi1: 'Field Charge', kpi2: 'Field State', kpi3: 'Charge Flux', kpi4: 'Half-Recharge' }
        : { header: 'RESERVE', kpi1: 'Capacitance Index', kpi2: 'Cognitive State', kpi3: 'Trend', kpi4: 'T½ Recovery' };

  const TrendIcon = trendDir === 'up' ? TrendingUp : trendDir === 'down' ? TrendingDown : Minus;
  const panelBg = isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200';
  const dimText = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const strongText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={lens === 'INTUITIVE' ? 'Brain Battery' : 'Neuro-Capacitance'}
      subtitle={lens === 'INTUITIVE' ? `How much calm mental energy you have left · ${loadLabel}` : `Prefrontal-Vagal Cognitive Reserve · ${loadLabel}`}
      icon={<Brain className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label={labels.header}
          value={calibrating ? '…' : Math.round(cap)}
          unit={calibrating ? '' : '/100'}
          accentColor={color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={lens === 'INTUITIVE' ? 'Brain battery' : 'Neurovisceral'}
      coachingAccentColor={color}
      haloAccentHex={color}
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
            <ActionRangeControl
              label={lens === 'INTUITIVE' ? 'Low line' : 'Gate'}
              value={reserveGate}
              min={40}
              max={80}
              step={5}
              valueLabel={`${reserveGate}`}
              onChange={(v: number) => updatePersisted({ gate: v })}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-2">
              {testPhase === 'idle' && (
                <ActionSegmentedControl<TaskMode>
                  options={[
                    { value: 'STROOP', label: 'Stroop' },
                    { value: 'MATH', label: 'Math' }
                  ]}
                  value={taskMode}
                  onChange={setTaskMode}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  ariaLabel="Select cognitive stressor drill"
                />
              )}
              <ActionToggleButton
                active={baselineAnchor !== null}
                disabled={calibrating && baselineAnchor === null}
                onClick={() => updatePersisted({ anchor: baselineAnchor !== null ? null : Math.round(cap) })}
                icon={baselineAnchor !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={baselineAnchor !== null ? `Clear ${Math.round(baselineAnchor)}` : lens === 'INTUITIVE' ? 'Mark this level' : 'Anchor'}
                title={lens === 'INTUITIVE' ? 'Remember this battery level to compare with later' : 'Save the current reserve as a reference point (kept across reloads)'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={testPhase !== 'idle'}
                disabled={calibrating && testPhase === 'idle'}
                onClick={testPhase === 'idle' ? startTest : cancelTest}
                icon={testPhase === 'idle' ? <Play className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                label={testPhase === 'idle' ? (lens === 'INTUITIVE' ? 'Brain Test' : 'Load Test') : 'Stop Test'}
                title={lens === 'INTUITIVE' ? '4-minute test: rest 1 min, interactive focus drill 1½ min, then recover 1½ min.' : '4-minute cognitive load test: 60 s rest, 90 s interactive Stroop or Mental Math drill, 90 s recovery.'}
                accent="violet"
                isDarkMode={isDarkMode}
              />
            </div>
          }
        />

        <div className={`w-full h-60 rounded-xl border overflow-hidden ${panelBg}`}>
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Neuro-capacitance gauge with personal baseline band and five-minute reserve trace"
          />
        </div>

        {testPhase !== 'idle' && (
          <div className={`rounded-xl border px-3.5 py-3 flex flex-col gap-2.5 ${panelBg}`}>
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className={strongText}>
                {lens === 'INTUITIVE' ? 'Brain test' : 'Load test'} · {phaseLabel}
              </span>
              <span className={dimText}>
                {Math.floor(phaseRemaining / 60)}:{String(phaseRemaining % 60).padStart(2, '0')}
              </span>
            </div>
            <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full rounded-full bg-violet-400/80 transition-[width] duration-1000 ease-linear"
                style={{ width: `${(phaseElapsed / phaseDur) * 100}%` }}
              />
            </div>

            {testPhase === 'task' && (
              <div
                className={`mt-1 pt-2.5 border-t flex flex-col items-center gap-3 ${
                  isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
                }`}
              >
                <div className="w-full flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>
                    {taskMode === 'STROOP' ? 'Tap the INK COLOR (ignore the word)' : 'Select the exact answer'}
                  </span>
                  <span className="tabular-nums">
                    {drillStats.total > 0
                      ? `${Math.round((drillStats.correct / drillStats.total) * 100)}% · ${Math.round(
                          drillStats.rtSumMs / drillStats.total
                        )} ms · ${drillStats.total} trials`
                      : 'Ready'}
                  </span>
                </div>
                <div
                  className="text-2xl sm:text-3xl font-mono font-bold tracking-wider select-none py-1"
                  style={{ color: drillPrompt.inkHex ?? (isDarkMode ? '#f8fafc' : '#0f172a') }}
                >
                  {drillPrompt.text}
                </div>
                <div className="grid grid-cols-4 gap-2 w-full">
                  {drillPrompt.options.map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => answerDrill(opt.id)}
                      className={`py-2 px-2 rounded-lg border font-mono text-xs font-semibold transition-colors cursor-pointer ${
                        isDarkMode
                          ? 'bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800 hover:border-slate-500'
                          : 'bg-white border-slate-300 text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <MetricReadout
            label={labels.kpi1}
            value={calibrating ? '…' : Math.round(cap)}
            unit={calibrating ? '' : '/100'}
            sublabel={
              deltaCap !== null
                ? lens === 'INTUITIVE'
                  ? `${deltaCap >= 0 ? '+' : ''}${deltaCap} vs your mark`
                  : `Δ ${deltaCap >= 0 ? '+' : ''}${deltaCap} vs anchor`
                : respFactor < 0.98
                  ? `Resp corr −${Math.round((1 - respFactor) * 100)}%${postureFactor > 1.01 ? ` · Tilt +${Math.round((postureFactor - 1) * 100)}%` : ''}`
                  : postureFactor > 1.01
                    ? `Posture tilt +${Math.round((postureFactor - 1) * 100)}%`
                    : loadLabel
            }
            tooltip={lens === 'INTUITIVE' ? 'Mostly from how relaxed your heart rhythm is, adjusted for breathing pace, posture tilt, and movement.' : '45% ln(RMSSD), 25% personal z-score, 20% HFnu, 10% coherence, adjusted for movement, slow-breathing RSA inflation (<8.5 br/min), and orthostatic tilt.'}
            provenance="MODEL"
            accentColor={color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.kpi2}
            value={lens === 'INTUITIVE' ? loadLabel : stateWord}
            sublabel={lens === 'INTUITIVE' ? `Low line ${reserveGate}${motionFactor < 0.95 ? ' · moving lowers it' : ''}` : `Gate ${reserveGate}${motionFactor < 0.95 ? ` · movement −${Math.round((1 - motionFactor) * 100)}%` : respRate > 2 ? ` · ${respRate.toFixed(1)} br/m` : ''}`}
            provenance="MODEL"
            accentColor={color}
            isDarkMode={isDarkMode}
          />
          <div className={`rounded-xl border px-3 py-2.5 ${panelBg}`}>
            <div className={`text-[10px] uppercase tracking-wider font-mono ${dimText}`}>{labels.kpi3}</div>
            <div className={`mt-1 flex items-center gap-1.5 text-sm font-mono ${strongText}`}>
              <TrendIcon className="w-4 h-4" style={{ color: calibrating ? '#64748b' : color }} />
              {calibrating ? '—' : trendLabel}
            </div>
            <div className={`text-[10px] font-mono ${dimText}`}>
              {calibrating ? (lens === 'INTUITIVE' ? 'last minute' : 'last 60 s') : `${trendPerMin >= 0 ? '+' : ''}${trendPerMin.toFixed(1)} / min`}
            </div>
          </div>
          <MetricReadout
            label={labels.kpi4}
            value={lastTest ? (lastTest.halfRecoverySec === null ? '>90' : lastTest.halfRecoverySec) : '—'}
            unit={lastTest ? 's' : ''}
            sublabel={
              lastTest
                ? `${lens === 'INTUITIVE' ? 'Drop' : 'Drop'} ${lastTest.drop}${
                    lastTest.accuracyPct !== undefined ? ` · ${lastTest.accuracyPct}% · ${lastTest.meanRtMs}ms` : ` (${lastTest.restMean}→${lastTest.taskMin})`
                  }`
                : lens === 'INTUITIVE'
                  ? 'Run a Brain Test'
                  : 'Run a Load Test'
            }
            tooltip={lens === 'INTUITIVE' ? 'How many seconds it takes after the focus drill to win back half the battery you used. Shorter is better.' : 'Measured seconds after the Stroop/Math drill until vagal reserve regains half of its task drop.'}
            provenance="MEASURED"
            accentColor="#a78bfa"
            isDarkMode={isDarkMode}
          />
        </div>

        {persisted.tests.length > 1 && (
          <div className={`rounded-xl border px-3 py-2.5 ${panelBg}`}>
            <div className={`text-[10px] uppercase tracking-wider font-mono mb-1.5 ${dimText}`}>
              {lens === 'INTUITIVE' ? 'Past brain tests' : 'Load test history'} (last {Math.min(5, persisted.tests.length)})
            </div>
            <div className="flex flex-col gap-1">
              {persisted.tests
                .slice(-5)
                .reverse()
                .map(t => (
                  <div key={t.ts} className={`flex justify-between text-[11px] font-mono ${strongText}`}>
                    <span className={dimText}>
                      {new Date(t.ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      {t.taskMode ? ` · ${t.taskMode === 'STROOP' ? 'Stroop' : 'Math'}` : ''}
                    </span>
                    <span>
                      {lens === 'INTUITIVE' ? 'drop' : 'drop'} {t.drop} · T½ {t.halfRecoverySec === null ? '>90' : t.halfRecoverySec}s
                      {t.accuracyPct !== undefined ? ` · ${t.accuracyPct}% (${t.meanRtMs}ms)` : ''}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Thayer Neurovisceral Integration Model"
          classicalBody="Prefrontal executive networks regulate sinoatrial firing through the vagus nerve. Sustained cognitive load produces vagal withdrawal (falling RMSSD and HF share); a fast rebound after the load ends reflects preserved prefrontal-autonomic flexibility. The Load Test is a short serial-subtraction stressor with rest and recovery epochs."
          classicalFormula="C = (0.45·A(ln RMSSD) + 0.25·Z(ln RMSSD | baseline) + 0.20·HFnu + 0.10·Coh) × M(motion), EMA τ ≈ 10 s"
          frontierTitle="Bioelectric Membrane Headroom"
          frontierBody="Treat the autonomic baseline as a capacitor: a calm, coherent field stores charge and absorbs attentional spikes without collapsing into sympathetic noise. The half-recharge time after the Load Test is the field's time constant."
          frontierCitation="Thayer et al. (2009) Annals of Behavioral Medicine — Neurovisceral Integration; Laborde et al. (2017) Front. Psychol. — HRV and cardiac vagal tone"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
