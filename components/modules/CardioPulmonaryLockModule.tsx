import React, { useContext, useEffect, useRef, useState } from 'react';
import {
  Infinity as InfinityIcon,
  Gauge,
  Activity,
  Pause,
  Play,
  Bell,
  BellOff,
  BookmarkPlus,
  Check
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ActionToggleButton,
  ActionRangeControl
} from '../shared/ModuleTemplatePrimitives';
import { audioArbiter, createAudioContext } from '../../services/audioArbiter';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import {
  buildPacedRespReference,
  computeBaselliArxSplit
} from '../../services/nonStationaryDsp';
import type { ArxRespSplitMetrics, DiagnosticsMetrics } from '../../types';

interface CardioPulmonaryLockModuleProps {
  id: string;
  index: number;
  accBuffer: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
  /** Latest beat RR (ms). Used only when the full RR series is unavailable. */
  rr: number;
  /** Beat-to-beat RR series (ms), oldest first. */
  rrIntervals?: number[];
  /** Global analyzer CPC (ECG-derived respiration or RR-only proxy). Fallback only. */
  cpcCoherence: number;
  /** Global analyzer coherence spectrum, 32 bins over 0–0.4 Hz. Fallback only. */
  cpcSpectrum: number[];
  /** Worker-level Baselli ARX respiratory partial spectrum (optional fallback/seed). */
  arxRespSplit?: ArxRespSplitMetrics;
  diagnostics?: DiagnosticsMetrics;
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

type LockView = 'ARX' | 'ORBIT' | 'SPECTRUM' | 'GAUGE';
type Confidence = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
type CpcSource = 'CHEST_ACC' | 'GLOBAL' | 'NONE';

// ---------------------------------------------------------------------------
// DSP constants
// ---------------------------------------------------------------------------
const FS = 4; // Hz, common grid for breath + RR
const DT_MS = 1000 / FS;
const MAX_SAMPLES = FS * 90; // 90 s history
const WINDOW_SAMPLES = FS * 60; // 60 s analysis window
const MIN_SAMPLES = FS * 32; // ≥ 3 Welch segments
const SEG_LEN = 64; // 16 s segments
const SEG_STEP = 32; // 50 % overlap
const NFFT = 256; // zero-pad for smooth 0–0.4 Hz display
const F_MAX = 0.4;
const F_SPLIT = 0.1; // Thomas LFC / HFC boundary
const TREND_LEN = 120; // 2 min of 1 Hz CPC
const LOCK_HOLD_S = 5; // hysteresis dwell
const LOCK_EXIT_MARGIN = 8;

const safe = (n: number, fb = 0) => (Number.isFinite(n) ? n : fb);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

const makeBiquad = (type: 'lp' | 'hp', fc: number, fs: number): Biquad => {
  const w0 = (2 * Math.PI * fc) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b0 = type === 'lp' ? (1 - cos) / 2 : (1 + cos) / 2;
  const b1 = type === 'lp' ? 1 - cos : -(1 + cos);
  return { b0: b0 / a0, b1: b1 / a0, b2: b0 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
};

const HP = makeBiquad('hp', 0.05, FS);
const LP = makeBiquad('lp', 0.5, FS);

const runBiquad = (x: number[], c: Biquad): number[] => {
  const y = new Array<number>(x.length);
  let x1 = x[0] ?? 0;
  let x2 = x1;
  let y1 = c === HP ? 0 : x1;
  let y2 = y1;
  for (let i = 0; i < x.length; i++) {
    const v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
};

/** Zero-phase 0.05–0.5 Hz bandpass (filtfilt with reflected padding). */
const bandpass = (src: number[]): number[] => {
  const n = src.length;
  if (n < 8) return src.map(() => 0);
  let mean = 0;
  for (const v of src) mean += v;
  mean /= n;
  const pad = Math.min(n - 1, 40);
  const ext: number[] = [];
  for (let i = pad; i >= 1; i--) ext.push(2 * src[0] - src[i] - mean);
  for (let i = 0; i < n; i++) ext.push(src[i] - mean);
  for (let i = n - 2; i >= n - 1 - pad; i--) ext.push(2 * src[n - 1] - src[i] - mean);
  let y = runBiquad(runBiquad(ext, HP), LP);
  y.reverse();
  y = runBiquad(runBiquad(y, HP), LP);
  y.reverse();
  return y.slice(pad, pad + n);
};

const stdOf = (a: number[]) => {
  if (a.length < 2) return 0;
  let m = 0;
  for (const v of a) m += v;
  m /= a.length;
  let s = 0;
  for (const v of a) s += (v - m) * (v - m);
  return Math.sqrt(s / (a.length - 1));
};

/** Breath frequency from mean interval between upward zero crossings (more precise than 16 s spectral bins). */
const zeroCrossHz = (x: number[]): number | null => {
  const sd = stdOf(x);
  if (sd <= 0) return null;
  const hyst = sd * 0.3;
  const ups: number[] = [];
  let armed = false;
  for (let i = 1; i < x.length; i++) {
    if (x[i] < -hyst) armed = true;
    if (armed && x[i - 1] < 0 && x[i] >= 0) {
      const frac = x[i - 1] / (x[i - 1] - x[i]);
      ups.push(i - 1 + frac);
      armed = false;
    }
  }
  if (ups.length < 3) return null;
  const hz = ((ups.length - 1) * FS) / (ups[ups.length - 1] - ups[0]);
  return hz >= 0.04 && hz <= 0.6 ? hz : null;
};

interface SpectralResult {
  freqs: number[];
  coherence: number[];
  coupling: number[]; // Thomas-style |Pxy| · MSC, normalised 0–1
  segments: number;
  breathHz: number;
  breathProminence: number;
  cpcAtBreath: number; // 0–100
  phaseDeg: number; // RR relative to breath at breath frequency
  phaseStability: number; // mean resultant length 0–100
  hfcLfcRatio: number;
}

/** Welch magnitude-squared coherence + per-segment phase at the breath peak. */
const analyzeCoupling = (rr: number[], br: number[]): SpectralResult | null => {
  const n = Math.min(rr.length, br.length);
  if (n < MIN_SAMPLES) return null;
  const kMax = Math.floor((F_MAX * NFFT) / FS);
  const kMin = 1;
  const nb = kMax - kMin + 1;
  const pxx = new Float64Array(nb);
  const pyy = new Float64Array(nb);
  const pxyRe = new Float64Array(nb);
  const pxyIm = new Float64Array(nb);
  const segRe: Float64Array[] = [];
  const segIm: Float64Array[] = [];

  const hann = new Float64Array(SEG_LEN);
  for (let i = 0; i < SEG_LEN; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (SEG_LEN - 1)));

  let segments = 0;
  for (let start = 0; start + SEG_LEN <= n; start += SEG_STEP) {
    let mx = 0;
    let my = 0;
    for (let i = 0; i < SEG_LEN; i++) {
      mx += rr[start + i];
      my += br[start + i];
    }
    mx /= SEG_LEN;
    my /= SEG_LEN;
    const cRe = new Float64Array(nb);
    const cIm = new Float64Array(nb);
    for (let b = 0; b < nb; b++) {
      const k = b + kMin;
      let xr = 0;
      let xi = 0;
      let yr = 0;
      let yi = 0;
      for (let i = 0; i < SEG_LEN; i++) {
        const ang = (-2 * Math.PI * k * i) / NFFT;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const xv = (rr[start + i] - mx) * hann[i];
        const yv = (br[start + i] - my) * hann[i];
        xr += xv * c;
        xi += xv * s;
        yr += yv * c;
        yi += yv * s;
      }
      pxx[b] += xr * xr + xi * xi;
      pyy[b] += yr * yr + yi * yi;
      // X · conj(Y)
      const re = xr * yr + xi * yi;
      const im = xi * yr - xr * yi;
      pxyRe[b] += re;
      pxyIm[b] += im;
      cRe[b] = re;
      cIm[b] = im;
    }
    segRe.push(cRe);
    segIm.push(cIm);
    segments++;
  }
  if (segments < 3) return null;

  const freqs: number[] = [];
  const coherence: number[] = [];
  const crossMag: number[] = [];
  for (let b = 0; b < nb; b++) {
    freqs.push(((b + kMin) * FS) / NFFT);
    const den = pxx[b] * pyy[b];
    const cm = Math.hypot(pxyRe[b], pxyIm[b]);
    coherence.push(den > 1e-18 ? clamp((cm * cm) / den, 0, 1) : 0);
    crossMag.push(cm);
  }

  // Breath peak from respiration auto-spectrum (0.05–0.4 Hz)
  let peakB = -1;
  let peakV = 0;
  let sumV = 0;
  let cnt = 0;
  for (let b = 0; b < nb; b++) {
    if (freqs[b] < 0.05) continue;
    sumV += pyy[b];
    cnt++;
    if (pyy[b] > peakV) {
      peakV = pyy[b];
      peakB = b;
    }
  }
  if (peakB < 0) return null;
  const breathProminence = cnt > 0 && sumV > 0 ? peakV / (sumV / cnt) : 0;

  let cohSum = 0;
  let cohN = 0;
  for (let b = Math.max(0, peakB - 1); b <= Math.min(nb - 1, peakB + 1); b++) {
    cohSum += coherence[b];
    cohN++;
  }

  // Circular statistics of RR–breath phase across segments at the breath bin
  let sRe = 0;
  let sIm = 0;
  for (let s = 0; s < segments; s++) {
    const m = Math.hypot(segRe[s][peakB], segIm[s][peakB]);
    if (m < 1e-18) continue;
    sRe += segRe[s][peakB] / m;
    sIm += segIm[s][peakB] / m;
  }
  const R = Math.hypot(sRe, sIm) / segments;
  const phaseDeg = (Math.atan2(sIm, sRe) * 180) / Math.PI;

  // Parabolic peak interpolation (bins are 0.94 /min apart)
  let refinedHz = freqs[peakB];
  if (peakB > 0 && peakB < nb - 1) {
    const a = pyy[peakB - 1];
    const c = pyy[peakB + 1];
    const den = a - 2 * peakV + c;
    if (Math.abs(den) > 1e-18) refinedHz += clamp((0.5 * (a - c)) / den, -0.5, 0.5) * (FS / NFFT);
  }

  const couplingRaw = crossMag.map((cm, b) => cm * coherence[b]);
  const maxC = Math.max(1e-18, ...couplingRaw);
  let lfc = 0;
  let hfc = 0;
  couplingRaw.forEach((v, b) => {
    if (freqs[b] < F_SPLIT) lfc += v;
    else hfc += v;
  });

  return {
    freqs,
    coherence,
    coupling: couplingRaw.map(v => v / maxC),
    segments,
    breathHz: zeroCrossHz(br.slice(-n)) ?? refinedHz,
    breathProminence,
    cpcAtBreath: (cohSum / Math.max(1, cohN)) * 100,
    phaseDeg,
    phaseStability: R * 100,
    hfcLfcRatio: lfc > 1e-18 ? hfc / lfc : 0
  };
};

/** Lens-specific copy so labels and coaching follow the global Intuitive / Empirical / Frontier lens. */
const LENS_COPY: Record<
  ScienceLens,
  { cpc: string; cpcSub: string; stability: string; stabilitySub: string; phase: string; rate: string }
> = {
  INTUITIVE: {
    cpc: 'Heart–Breath Sync',
    cpcSub: 'How closely your heart follows your breath',
    stability: 'Rhythm Steadiness',
    stabilitySub: 'Same timing breath after breath',
    phase: 'Timing Offset',
    rate: 'Breathing Pace'
  },
  CLASSICAL: {
    cpc: 'CPC @ f_resp',
    cpcSub: 'Welch MSC, RR × chest resp',
    stability: 'Phase Consistency',
    stabilitySub: 'Mean resultant length R',
    phase: 'RR–Resp Phase',
    rate: 'Resp Rate'
  },
  FRONTIER: {
    cpc: 'Phase-Lock Index',
    cpcSub: 'Cardiorespiratory entrainment',
    stability: 'Entrainment Stability',
    stabilitySub: 'Phase-attractor persistence',
    phase: 'Phase Offset φ',
    rate: 'Driving Frequency'
  }
};

interface UiSnapshot {
  cpc: number | null;
  source: CpcSource;
  confidence: Confidence;
  segments: number;
  breathBpm: number | null;
  phaseDeg: number | null;
  stability: number | null;
  hfcLfc: number | null;
  locked: boolean;
  bpm: number;
  rmssd: number;
}

const INITIAL_UI: UiSnapshot = {
  cpc: null,
  source: 'NONE',
  confidence: 'NONE',
  segments: 0,
  breathBpm: null,
  phaseDeg: null,
  stability: null,
  hfcLfc: null,
  locked: false,
  bpm: 0,
  rmssd: 0
};

const mixHex = (a: [number, number, number], b: [number, number, number], t: number) =>
  `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)}, ${Math.round(a[1] + (b[1] - a[1]) * t)}, ${Math.round(
    a[2] + (b[2] - a[2]) * t
  )})`;
const CYAN: [number, number, number] = [34, 211, 238];
const AMBER: [number, number, number] = [251, 191, 36];

/**
 * Cardio-Pulmonary Phase Lock.
 * Chest-wall respiration and beat-to-beat RR are resampled onto a shared 4 Hz grid,
 * zero-phase bandpassed (0.05–0.5 Hz), and compared over a 60 s Welch window to give
 * an honest CPC, breath rate, RR–breath phase angle and phase consistency.
 */
export const CardioPulmonaryLockModule: React.FC<CardioPulmonaryLockModuleProps> = ({
  id,
  index,
  accBuffer,
  rr,
  rrIntervals,
  cpcCoherence,
  cpcSpectrum,
  arxRespSplit,
  diagnostics,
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

  const [view, setView] = useState<LockView>('ARX');
  const [lockThreshold, setLockThreshold] = useState(60);
  const [isFrozen, setIsFrozen] = useState(false);
  const [chimeOn, setChimeOn] = useState(false);
  const [ui, setUi] = useState<UiSnapshot>(INITIAL_UI);
  const [localArx, setArx] = useState<ArxRespSplitMetrics | null>(null);
  const arx = localArx ?? arxRespSplit ?? null;
  const [loggedAt, setLoggedAt] = useState<number | null>(null);

  // ---- RR series anchoring: newest beat is assumed to have arrived when the array changed
  const rrAnchorRef = useRef<{ arr: number[]; ts: number }>({ arr: [], ts: 0 });
  const rrFallbackRef = useRef<number[]>([]);
  useEffect(() => {
    if (rrIntervals && rrIntervals.length > 0) {
      rrAnchorRef.current = { arr: rrIntervals, ts: Date.now() };
    }
  }, [rrIntervals]);
  useEffect(() => {
    if (rrIntervals && rrIntervals.length > 0) return;
    if (rr > 300 && rr < 2000) {
      const next = [...rrFallbackRef.current, rr].slice(-200);
      rrFallbackRef.current = next;
      rrAnchorRef.current = { arr: next, ts: Date.now() };
    }
  }, [rr, rrIntervals]);

  const plain = globalLens === 'INTUITIVE';
  const liveRef = useRef({ view, lockThreshold, isFrozen, isDarkMode, cpcCoherence, cpcSpectrum, chimeOn, plain });
  liveRef.current = { view, lockThreshold, isFrozen, isDarkMode, cpcCoherence, cpcSpectrum, chimeOn, plain };

  const engineRef = useRef({
    // breath ingestion
    lastAccT: 0,
    binStart: 0,
    binSum: [0, 0, 0],
    binN: 0,
    t: [] as number[],
    raw: [[], [], []] as number[][],
    axis: 0,
    // filtered (recomputed at 4 Hz)
    fBreath: [] as number[],
    fRr: [] as number[],
    breathValid: false,
    lastAccWall: 0,
    // analysis (1 Hz)
    lastAnalysis: 0,
    spectral: null as SpectralResult | null,
    arxSplit: null as ArxRespSplitMetrics | null,
    trend: [] as number[],
    lockedFlag: false,
    enterCount: 0,
    exitCount: 0,
    // render easing
    lockBlend: 0,
    needleDeg: 0,
    headX: 0,
    headY: 0
  });

  // ---- Opt-in lock chime (off by default), registered with the audio arbiter
  const audioRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    const unregister = audioArbiter.register('cardiopulmonary-chime', 'SYNTH', () => {
      audioRef.current?.suspend().catch(() => {});
    });
    return () => {
      unregister();
      audioRef.current?.close().catch(() => {});
      audioRef.current = null;
    };
  }, []);

  const toggleChime = () => {
    setChimeOn(prev => {
      const next = !prev;
      if (next) {
        if (!audioRef.current) audioRef.current = createAudioContext();
        audioRef.current?.resume().catch(() => {});
      } else {
        audioArbiter.release('cardiopulmonary-chime');
        audioRef.current?.suspend().catch(() => {});
      }
      return next;
    });
  };

  const playLockChime = () => {
    const ctx = audioRef.current;
    if (!ctx) return;
    audioArbiter.claim('cardiopulmonary-chime');
    ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(432, now);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.05, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 1.9);
    osc.onended = () => audioArbiter.release('cardiopulmonary-chime');
  };
  const chimeRef = useRef(playLockChime);
  chimeRef.current = playLockChime;

  // -------------------------------------------------------------------------
  // Signal engine (runs inside the CanvasStage frame loop, pauses with it)
  // -------------------------------------------------------------------------
  const rrOnGrid = (grid: number[]): number[] => {
    const { arr, ts } = rrAnchorRef.current;
    if (arr.length < 4 || grid.length === 0) return [];
    const n = arr.length;
    const times = new Array<number>(n);
    times[n - 1] = ts;
    for (let i = n - 2; i >= 0; i--) times[i] = times[i + 1] - arr[i + 1];
    const out = new Array<number>(grid.length);
    let j = 0;
    for (let g = 0; g < grid.length; g++) {
      const tg = grid[g];
      if (tg <= times[0]) {
        out[g] = arr[0];
        continue;
      }
      while (j < n - 2 && times[j + 1] < tg) j++;
      if (tg >= times[n - 1]) {
        out[g] = arr[n - 1];
        continue;
      }
      const span = Math.max(1, times[j + 1] - times[j]);
      const f = clamp((tg - times[j]) / span, 0, 1);
      out[g] = arr[j] + (arr[j + 1] - arr[j]) * f;
    }
    return out;
  };

  const ingest = () => {
    const e = engineRef.current;
    const buf = accBuffer.current;
    const nowWall = Date.now();
    if (buf && buf.length > 0) {
      for (let i = 0; i < buf.length; i++) {
        const s = buf[i];
        if (s.t <= e.lastAccT) continue;
        e.lastAccT = s.t;
        e.lastAccWall = nowWall;
        if (e.binStart === 0) e.binStart = s.t;
        // Gap (module was paused) → restart history so filters never see a discontinuity
        if (s.t - e.binStart > 2000) {
          e.t = [];
          e.raw = [[], [], []];
          e.binStart = s.t;
          e.binSum = [0, 0, 0];
          e.binN = 0;
        }
        while (s.t - e.binStart >= DT_MS) {
          if (e.binN > 0) {
            e.t.push(e.binStart + DT_MS / 2);
            for (let a = 0; a < 3; a++) e.raw[a].push(e.binSum[a] / e.binN);
          } else if (e.t.length > 0) {
            e.t.push(e.binStart + DT_MS / 2);
            for (let a = 0; a < 3; a++) e.raw[a].push(e.raw[a][e.raw[a].length - 1]);
          }
          e.binStart += DT_MS;
          e.binSum = [0, 0, 0];
          e.binN = 0;
          if (e.t.length > MAX_SAMPLES) {
            e.t.shift();
            for (let a = 0; a < 3; a++) e.raw[a].shift();
          }
          e.fBreath = []; // mark dirty
        }
        e.binSum[0] += s.x;
        e.binSum[1] += s.y;
        e.binSum[2] += s.z;
        e.binN++;
      }
    }
    return nowWall;
  };

  const refilter = () => {
    const e = engineRef.current;
    if (e.fBreath.length === e.t.length && e.t.length > 0) return;
    const win = Math.min(e.t.length, WINDOW_SAMPLES);
    if (win < 24) {
      e.fBreath = [];
      e.fRr = [];
      return;
    }
    const start = e.t.length - win;
    const grid = e.t.slice(start);
    // Pick the accelerometer axis with the strongest respiratory-band motion (sticky by 25 %)
    const fAxes = e.raw.map(axis => bandpass(axis.slice(start)));
    const sds = fAxes.map(stdOf);
    let best = e.axis;
    for (let a = 0; a < 3; a++) if (sds[a] > sds[best] * 1.25) best = a;
    e.axis = best;
    e.fBreath = fAxes[best];
    const rrg = rrOnGrid(grid);
    e.fRr = rrg.length === grid.length ? bandpass(rrg) : [];
    e.breathValid = sds[best] > 0.0015 && e.fRr.length === e.fBreath.length;
    // keep dirty-check length aligned with e.t
    if (e.fBreath.length < e.t.length) {
      const padN = e.t.length - e.fBreath.length;
      e.fBreath = new Array(padN).fill(0).concat(e.fBreath);
      e.fRr = e.fRr.length ? new Array(padN).fill(0).concat(e.fRr) : [];
    }
  };

  const analyze = (nowWall: number) => {
    const e = engineRef.current;
    const live = liveRef.current;
    const fresh = nowWall - e.lastAccWall < 2000;
    const valid = fresh && e.breathValid && e.fRr.length === e.fBreath.length;
    const win = Math.min(e.fBreath.length, WINDOW_SAMPLES);
    const spec = valid
      ? analyzeCoupling(e.fRr.slice(-win), e.fBreath.slice(-win))
      : null;
    e.spectral = spec;

    // Pillar 1: Baselli ARX / Cross-Spectral Squared-Coherence Respiratory Split S_{t/r}(f) vs S_{t/wt}(f)
    const pacerSnap = breathSessionBridge.getSnapshot();
    const pacerPhaseRad =
      pacerSnap && pacerSnap.isRunning
        ? (pacerSnap.phaseLabel.toLowerCase().includes('exhale')
            ? Math.PI + pacerSnap.progress * Math.PI
            : pacerSnap.progress * Math.PI)
        : undefined;
    let arxSplit: ArxRespSplitMetrics | null = null;
    if (valid && win >= 64) {
      arxSplit = computeBaselliArxSplit(
        e.fRr.slice(-win),
        e.fBreath.slice(-win),
        FS,
        'CHEST_ACC',
        pacerPhaseRad
      );
    } else if (rrAnchorRef.current.arr.length >= 24) {
      // Fall back to Breath Studio pacer cadence or nominal 0.25 Hz respiratory reference when chest ACC is absent
      const rrArr = rrAnchorRef.current.arr.slice(-120);
      const meanRrSec = rrArr.reduce((a, b) => a + b, 0) / Math.max(1, rrArr.length) / 1000;
      const totalSec = Math.min(60, Math.max(20, rrArr.length * meanRrSec));
      const nGrid = Math.max(64, Math.round(totalSec * FS));
      const tEnd = rrAnchorRef.current.ts || nowWall;
      const grid: number[] = new Array(nGrid);
      for (let i = 0; i < nGrid; i++) grid[i] = tEnd - (nGrid - 1 - i) * DT_MS;
      const rrGrid = rrOnGrid(grid);
      const rateBpm = pacerSnap && pacerSnap.isRunning && pacerSnap.rateBpm ? pacerSnap.rateBpm : 12;
      const refWave = buildPacedRespReference(rrGrid.length, FS, rateBpm, pacerPhaseRad ?? 0);
      arxSplit = computeBaselliArxSplit(
        bandpass(rrGrid),
        refWave,
        FS,
        pacerSnap && pacerSnap.isRunning ? 'PACER' : 'CHEST_ACC',
        pacerPhaseRad
      );
    }
    e.arxSplit = arxSplit;
    setArx(arxSplit);

    let cpc: number | null = null;
    let source: CpcSource = 'NONE';
    let confidence: Confidence = 'NONE';
    if (spec) {
      cpc = spec.cpcAtBreath;
      source = 'CHEST_ACC';
      confidence =
        spec.segments >= 5 && spec.breathProminence > 3 ? 'HIGH' : spec.segments >= 4 ? 'MEDIUM' : 'LOW';
    } else if (live.cpcCoherence > 0) {
      cpc = clamp(safe(live.cpcCoherence), 0, 100);
      source = 'GLOBAL';
      confidence = 'LOW';
    } else if (valid) {
      confidence = 'NONE';
    }

    e.trend.push(cpc ?? NaN);
    if (e.trend.length > TREND_LEN) e.trend.shift();

    // Lock with hysteresis (needs own measurement, ≥ MEDIUM confidence and stable phase)
    const thr = live.lockThreshold;
    const canEnter =
      cpc !== null && spec !== null && confidence !== 'LOW' && cpc >= thr && spec.phaseStability >= 50;
    const mustExit = cpc === null || spec === null || cpc < thr - LOCK_EXIT_MARGIN;
    if (!e.lockedFlag) {
      e.enterCount = canEnter ? e.enterCount + 1 : 0;
      if (e.enterCount >= LOCK_HOLD_S) {
        e.lockedFlag = true;
        e.exitCount = 0;
        if (live.chimeOn) chimeRef.current();
      }
    } else {
      e.exitCount = mustExit ? e.exitCount + 1 : 0;
      if (e.exitCount >= LOCK_HOLD_S) {
        e.lockedFlag = false;
        e.enterCount = 0;
      }
    }

    // RR summary (last 60 s of beats)
    const arr = rrAnchorRef.current.arr;
    let acc = 0;
    let k = arr.length - 1;
    while (k > 0 && acc < 60000) acc += arr[k--];
    const recent = arr.slice(k + 1);
    let bpm = 0;
    let rmssd = 0;
    if (recent.length >= 3) {
      bpm = 60000 / (recent.reduce((s, v) => s + v, 0) / recent.length);
      let sq = 0;
      for (let i = 1; i < recent.length; i++) sq += (recent[i] - recent[i - 1]) ** 2;
      rmssd = Math.sqrt(sq / (recent.length - 1));
    }

    setUi({
      cpc: cpc === null ? null : Math.round(cpc),
      source,
      confidence,
      segments: spec?.segments ?? 0,
      breathBpm: spec ? Math.round(spec.breathHz * 60 * 10) / 10 : null,
      phaseDeg: spec ? Math.round(spec.phaseDeg) : null,
      stability: spec ? Math.round(spec.phaseStability) : null,
      hfcLfc: spec ? Math.round(spec.hfcLfcRatio * 100) / 100 : null,
      locked: e.lockedFlag,
      bpm: Math.round(bpm),
      rmssd: Math.round(rmssd)
    });
  };

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------
  const drawMessage = (ctx: CanvasRenderingContext2D, w: number, h: number, dark: boolean, lines: string[]) => {
    ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    lines.forEach((l, i) => ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 16));
    ctx.textAlign = 'left';
  };

  const specFluidRef = useRef({
    coupling: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    coherence: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    fallback: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    breathHz: 0,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    tmpF: new Float32Array(0),
    tmpV: new Float32Array(0)
  });

  const handleDraw = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const live = liveRef.current;
    const e = engineRef.current;
    const dark = live.isDarkMode;

    if (!live.isFrozen) {
      const nowWall = ingest();
      refilter();
      if (nowWall - e.lastAnalysis >= 1000) {
        e.lastAnalysis = nowWall;
        analyze(nowWall);
      }
    }

    // Slow colour easing (~3 s) so the lock state never flashes
    e.lockBlend += ((e.lockedFlag ? 1 : 0) - e.lockBlend) * Math.min(1, dt * 0.7);
    const accent = mixHex(CYAN, AMBER, e.lockBlend);
    const muted = dark ? '#94a3b8' : '#475569';
    const grid = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';

    ctx.clearRect(0, 0, width, height);
    const fresh = Date.now() - e.lastAccWall < 2000;
    const hasOrbit = fresh && e.breathValid && e.fBreath.length >= 24;

    if (live.view === 'ARX') {
      const split = e.arxSplit;
      const padL = 36;
      const padR = 14;
      const padT = 22;
      const padB = 26;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;
      const fx = (f: number) => padL + (f / F_MAX) * plotW;

      // Subtle LF (0.04-0.15) & HF (0.15-0.40) background shading
      ctx.fillStyle = 'rgba(251, 191, 36, 0.06)';
      ctx.fillRect(fx(0.04), padT, fx(0.15) - fx(0.04), plotH);
      ctx.fillStyle = 'rgba(45, 212, 191, 0.06)';
      ctx.fillRect(fx(0.15), padT, fx(0.4) - fx(0.15), plotH);

      if (!split || !split.ready || split.freqs.length < 4) {
        drawMessage(ctx, width, height, dark, [
          live.plain ? 'Separating breath waves from vascular control…' : 'Computing Baselli ARX partial spectra S_t/r(f) & S_t/wt(f)…',
          live.plain ? 'Gathering ~30 s of heartbeats and breath' : 'Needs ≥ 64 uniform 4 Hz samples (chest ACC or Breath Studio pacer)'
        ]);
      } else {
        const n = split.freqs.length;
        let maxP = 1e-6;
        for (let i = 0; i < n; i++) {
          if (split.totalPsd[i] > maxP) maxP = split.totalPsd[i];
        }
        const yOf = (v: number) => padT + plotH - clamp(v / (maxP * 1.08), 0, 1) * plotH;

        // 1. Non-coherent cardiovascular control partial spectrum S_{t/wt}(f) (amber filled area)
        ctx.beginPath();
        ctx.moveTo(fx(split.freqs[0]), padT + plotH);
        for (let i = 0; i < n; i++) ctx.lineTo(fx(split.freqs[i]), yOf(split.nonCoherentPsd[i]));
        ctx.lineTo(fx(split.freqs[n - 1]), padT + plotH);
        ctx.closePath();
        ctx.fillStyle = 'rgba(251, 191, 36, 0.30)';
        ctx.fill();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = fx(split.freqs[i]);
          const y = yOf(split.nonCoherentPsd[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // 2. Respiration-coherent partial spectrum S_{t/r}(f) (teal/cyan filled area)
        ctx.beginPath();
        ctx.moveTo(fx(split.freqs[0]), padT + plotH);
        for (let i = 0; i < n; i++) ctx.lineTo(fx(split.freqs[i]), yOf(split.respCoherentPsd[i]));
        ctx.lineTo(fx(split.freqs[n - 1]), padT + plotH);
        ctx.closePath();
        ctx.fillStyle = 'rgba(34, 211, 238, 0.36)';
        ctx.fill();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = fx(split.freqs[i]);
          const y = yOf(split.respCoherentPsd[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // 3. Total RR spectrum envelope S_tt(f) (dashed slate/white outline)
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.65)' : 'rgba(15, 23, 42, 0.55)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = fx(split.freqs[i]);
          const y = yOf(split.totalPsd[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();

        // Legend at top
        ctx.font = '10px monospace';
        ctx.fillStyle = '#22d3ee';
        ctx.fillText(`■ S_t/r(f) Resp-Coherent ${Math.round(split.respSharePct)}%`, padL + 4, 13);
        ctx.fillStyle = '#fbbf24';
        ctx.fillText(`■ S_t/wt(f) Non-Coherent ${Math.round(100 - split.respSharePct)}%`, padL + 190, 13);
      }

      // Frequency axis ticks
      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      [0.04, 0.1, 0.15, 0.25, 0.4].forEach(f =>
        ctx.fillText(live.plain ? `${Math.round(f * 60)}/m` : `${f.toFixed(2)}`, fx(f), height - 8)
      );
      ctx.textAlign = 'left';
    } else if (live.view === 'ORBIT') {
      const cx = width / 2;
      const cy = height / 2 - 6;
      const radius = Math.min(width, height) * 0.38;

      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - radius * 1.15, cy);
      ctx.lineTo(cx + radius * 1.15, cy);
      ctx.moveTo(cx, cy - radius * 1.15);
      ctx.lineTo(cx, cy + radius * 1.15);
      ctx.stroke();

      if (!hasOrbit) {
        drawMessage(ctx, width, height, dark, [
          live.plain ? 'Can’t see your breathing yet' : 'No chest-motion breath signal',
          live.plain ? 'Wear the chest strap and sit still for about 30 seconds' : 'Wear the chest strap and sit still for ~30 s'
        ]);
      } else {
        const breathPeriodS = e.spectral ? 1 / Math.max(0.05, e.spectral.breathHz) : 10;
        const span = Math.round(clamp(breathPeriodS * 1.6, 15, 30) * FS);
        const fb = e.fBreath.slice(-span);
        const fr = e.fRr.slice(-span);
        const sb = Math.max(1e-6, stdOf(e.fBreath.slice(-WINDOW_SAMPLES))) * 2.4;
        const sr = Math.max(1e-6, stdOf(e.fRr.slice(-WINDOW_SAMPLES))) * 2.4;
        const px = (v: number) => cx + clamp(v / sb, -1.15, 1.15) * radius;
        const py = (v: number) => cy - clamp(v / sr, -1.15, 1.15) * radius;

        ctx.lineCap = 'round';
        for (let i = 1; i < fb.length; i++) {
          const prog = i / fb.length;
          ctx.globalAlpha = 0.1 + prog * 0.8;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.2 + prog * 1.8;
          ctx.beginPath();
          ctx.moveTo(px(fb[i - 1]), py(fr[i - 1]));
          ctx.lineTo(px(fb[i]), py(fr[i]));
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        const tx = px(fb[fb.length - 1]);
        const ty = py(fr[fr.length - 1]);
        if (e.headX === 0 && e.headY === 0) {
          e.headX = tx;
          e.headY = ty;
        }
        const k = Math.min(1, dt * 3);
        e.headX += (tx - e.headX) * k;
        e.headY += (ty - e.headY) * k;
        ctx.beginPath();
        ctx.arc(e.headX, e.headY, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
      }

      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(live.plain ? 'Breathing (side to side) ↔ heartbeat timing (up and down)' : 'Chest breath (X, filtered) ↔ RR period (Y, filtered)', cx, height - 8);
      ctx.textAlign = 'left';
    } else if (live.view === 'SPECTRUM') {
      const padL = 30;
      const padR = 14;
      const padT = 20;
      const padB = 26;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;
      const fx = (f: number) => padL + (f / F_MAX) * plotW;
      const splitX = fx(F_SPLIT);

      ctx.fillStyle = 'rgba(251, 191, 36, 0.07)';
      ctx.fillRect(padL, padT, splitX - padL, plotH);
      ctx.fillStyle = 'rgba(45, 212, 191, 0.07)';
      ctx.fillRect(splitX, padT, padL + plotW - splitX, plotH);

      const spec = e.spectral;
      const sf = specFluidRef.current;
      const ensureBuf = (n: number) => {
        if (sf.xs.length < n) {
          sf.xs = new Float32Array(n);
          sf.ys = new Float32Array(n);
        }
        if (sf.tmpF.length < n) {
          sf.tmpF = new Float32Array(n);
          sf.tmpV = new Float32Array(n);
        }
      };

      if (spec) {
        // Superfluid: bins spring toward the latest Welch CPC estimate; freeze snaps exactly.
        if (live.isFrozen) {
          sf.coupling.snap(spec.freqs, spec.coupling);
          sf.coherence.snap(spec.freqs, spec.coherence);
          sf.breathHz = spec.breathHz;
        } else {
          sf.coupling.step(spec.freqs, spec.coupling, dt);
          sf.coherence.step(spec.freqs, spec.coherence, dt);
          sf.breathHz = sf.breathHz > 0 ? glide(sf.breathHz, spec.breathHz, 5, dt) : spec.breathHz;
        }

        const n = sf.coupling.freqs.length;
        ensureBuf(n);
        const yCoupling = (v: number) => padT + plotH - Math.min(1, Math.max(0, v)) * plotH * 0.92;
        for (let i = 0; i < n; i++) {
          sf.xs[i] = fx(sf.coupling.freqs[i]);
          sf.ys[i] = yCoupling(sf.coupling.values[i]);
        }

        // Split superfluid liquid fill + luminous crest at F_SPLIT (LFC amber / HFC teal)
        const drawBandSlice = (clipX: number, clipW: number, strokeHex: string, fillTop: string, fillBot: string) => {
          if (clipW <= 0 || n < 2) return;
          ctx.save();
          ctx.beginPath();
          ctx.rect(clipX, padT, clipW, plotH + 1);
          ctx.clip();

          ctx.beginPath();
          ctx.moveTo(sf.xs[0], padT + plotH);
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n, true);
          ctx.lineTo(sf.xs[n - 1], padT + plotH);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          grad.addColorStop(0, fillTop);
          grad.addColorStop(1, fillBot);
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.beginPath();
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
          ctx.strokeStyle = strokeHex;
          ctx.globalAlpha = 0.28;
          ctx.lineWidth = 4.5;
          ctx.lineJoin = 'round';
          ctx.stroke();

          ctx.globalAlpha = 0.95;
          ctx.lineWidth = 1.85;
          ctx.stroke();
          ctx.restore();
        };

        drawBandSlice(padL, splitX - padL, '#fbbf24', 'rgba(251, 191, 36, 0.44)', 'rgba(251, 191, 36, 0.04)');
        drawBandSlice(splitX, padL + plotW - splitX, '#2dd4bf', 'rgba(45, 212, 191, 0.44)', 'rgba(45, 212, 191, 0.04)');

        // Coherence curve overlay (monotone spline)
        if (n >= 2) {
          for (let i = 0; i < n; i++) {
            sf.xs[i] = fx(sf.coherence.freqs[i]);
            sf.ys[i] = padT + plotH - Math.min(1, Math.max(0, sf.coherence.values[i])) * plotH;
          }
          ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.85)' : 'rgba(15, 23, 42, 0.72)';
          ctx.lineWidth = 1.5;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
          ctx.stroke();
        }

        // Gliding breath peak marker + crest dot
        const bHz = sf.breathHz || spec.breathHz;
        const bx = fx(bHz);
        const by = yCoupling(sf.coupling.sampleAt(bHz));
        ctx.save();
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = accent;
        ctx.beginPath();
        ctx.moveTo(bx, padT);
        ctx.lineTo(bx, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(bx, by, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = accent;
        ctx.font = '10px monospace';
        ctx.textAlign = bx > width - 90 ? 'right' : 'left';
        ctx.fillText(`${live.plain ? 'your breathing' : 'breath'} ${(spec.breathHz * 60).toFixed(1)}/min`, bx + (bx > width - 90 ? -4 : 4), padT + plotH - 6);
        ctx.textAlign = 'left';
      } else if (live.cpcSpectrum && live.cpcSpectrum.length > 2) {
        const bins = live.cpcSpectrum;
        ensureBuf(bins.length);
        for (let i = 0; i < bins.length; i++) {
          sf.tmpF[i] = ((i + 0.5) / bins.length) * F_MAX;
          sf.tmpV[i] = clamp(bins[i], 0, 1);
        }
        if (live.isFrozen) {
          sf.fallback.snap(sf.tmpF.subarray(0, bins.length), sf.tmpV.subarray(0, bins.length));
        } else {
          sf.fallback.step(sf.tmpF.subarray(0, bins.length), sf.tmpV.subarray(0, bins.length), dt);
        }
        const n = sf.fallback.freqs.length;
        for (let i = 0; i < n; i++) {
          sf.xs[i] = fx(sf.fallback.freqs[i]);
          sf.ys[i] = padT + plotH - Math.min(1, Math.max(0, sf.fallback.values[i])) * plotH * 0.92;
        }
        ctx.beginPath();
        ctx.moveTo(sf.xs[0], padT + plotH);
        traceMonotoneSpline(ctx, sf.xs, sf.ys, n, true);
        ctx.lineTo(sf.xs[n - 1], padT + plotH);
        ctx.closePath();
        const fg = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        fg.addColorStop(0, 'rgba(148, 163, 184, 0.38)');
        fg.addColorStop(1, 'rgba(148, 163, 184, 0.04)');
        ctx.fillStyle = fg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.75)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
        ctx.stroke();

        ctx.fillStyle = muted;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(live.plain ? 'Rough estimate (no chest breathing signal)' : 'Global analyzer coherence (source unverified)', width / 2, padT + 26);
        ctx.textAlign = 'left';
      } else {
        sf.coupling.reset();
        sf.coherence.reset();
        sf.fallback.reset();
        sf.breathHz = 0;
        drawMessage(ctx, width, height, dark, live.plain ? ['Collecting about 30 seconds of breathing…', 'Keep breathing slowly and evenly'] : ['Collecting ≥ 32 s of breath + RR…', 'Needs 3 Welch segments before reporting']);
      }

      // Axis
      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.fillText(live.plain ? 'Slow drifts' : 'LFC 0.01–0.1 Hz', padL + 4, padT - 6);
      ctx.fillStyle = '#2dd4bf';
      ctx.fillText(live.plain ? 'Breathing zone' : 'HFC 0.1–0.4 Hz', splitX + 6, padT - 6);
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      [0, 0.1, 0.2, 0.3, 0.4].forEach(f => ctx.fillText(live.plain ? `${Math.round(f * 60)}/min` : f.toFixed(1), fx(f), height - 8));
      ctx.textAlign = 'left';
    } else {
      // GAUGE: phase dial (top) + 2-minute CPC trend (bottom)
      const dialH = height * 0.58;
      const cx = width / 2;
      const cy = dialH - 4;
      const r = Math.min(width * 0.32, dialH - 22);
      const angOf = (deg: number) => Math.PI + ((deg + 180) / 360) * Math.PI;

      ctx.strokeStyle = grid;
      ctx.lineWidth = 8;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      [-180, -90, 0, 90, 180].forEach(d => {
        const a = angOf(d);
        ctx.fillText(`${d}°`, cx + Math.cos(a) * (r + 14), cy + Math.sin(a) * (r + 14) + 3);
      });

      const spec = e.spectral;
      if (spec) {
        // Ease needle along the shortest arc (slow, never snaps)
        let diff = spec.phaseDeg - e.needleDeg;
        while (diff > 180) diff -= 360;
        while (diff < -180) diff += 360;
        e.needleDeg += diff * Math.min(1, dt * 0.8);
        if (e.needleDeg > 180) e.needleDeg -= 360;
        if (e.needleDeg < -180) e.needleDeg += 360;

        // Spread arc = circular SD
        const R = clamp(spec.phaseStability / 100, 0.01, 0.999);
        const cSd = clamp((Math.sqrt(-2 * Math.log(R)) * 180) / Math.PI, 4, 90);
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(cx, cy, r, angOf(clamp(e.needleDeg - cSd, -180, 180)), angOf(clamp(e.needleDeg + cSd, -180, 180)));
        ctx.stroke();
        ctx.globalAlpha = 1;

        const a = angOf(e.needleDeg);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6));
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.fillStyle = muted;
        ctx.font = '10px monospace';
        ctx.fillText(live.plain ? `Timing offset ${Math.round(spec.phaseDeg)}°` : `RR–breath phase ${Math.round(spec.phaseDeg)}°  ±${Math.round(cSd)}°`, cx, cy - r * 0.35);
      } else {
        ctx.fillStyle = muted;
        ctx.font = '10px monospace';
        ctx.fillText(live.plain ? 'Appears after about 30 seconds of breathing' : 'Phase appears after ~32 s of chest breath + RR', cx, cy - r * 0.35);
      }
      ctx.textAlign = 'left';

      // Trend
      const tTop = dialH + 14;
      const tH = height - tTop - 18;
      const tL = 30;
      const tW = width - tL - 14;
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(tL, tTop, tW, tH);
      const thrY = tTop + tH - (live.lockThreshold / 100) * tH;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
      ctx.beginPath();
      ctx.moveTo(tL, thrY);
      ctx.lineTo(tL + tW, thrY);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let pen = false;
      e.trend.forEach((v, i) => {
        const x = tL + tW - (e.trend.length - 1 - i) * (tW / (TREND_LEN - 1));
        if (!Number.isFinite(v)) {
          pen = false;
          return;
        }
        const y = tTop + tH - (v / 100) * tH;
        if (!pen) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        pen = true;
      });
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.fillText('100', 4, tTop + 8);
      ctx.fillText('0', 14, tTop + tH);
      ctx.textAlign = 'center';
      ctx.fillText(live.plain ? 'Sync · last 2 minutes' : 'CPC · last 2 min', tL + tW / 2, height - 5);
      ctx.textAlign = 'left';
    }
  };

  // -------------------------------------------------------------------------
  // Derived UI
  // -------------------------------------------------------------------------
  const locked = ui.locked;
  const accent = locked ? '#fbbf24' : '#22d3ee';
  const cpcText = ui.cpc === null ? '—' : ui.cpc;
  const sourceLabel =
    ui.source === 'CHEST_ACC'
      ? plain ? 'Chest strap movement' : 'Chest accelerometer'
      : ui.source === 'GLOBAL'
      ? plain ? 'Estimated from heartbeat (rough)' : 'Global analyzer (ECG-derived or RR proxy, unverified)'
      : plain ? 'No breathing signal' : 'No breath source';
  const confColor =
    ui.confidence === 'HIGH'
      ? 'text-emerald-400 border-emerald-500/40'
      : ui.confidence === 'MEDIUM'
      ? 'text-amber-300 border-amber-500/40'
      : 'text-slate-400 border-slate-600/50';

  const phaseText =
    ui.phaseDeg === null ? '—' : `${ui.phaseDeg > 0 ? '+' : ''}${ui.phaseDeg}`;
  const phaseSub =
    ui.phaseDeg === null
      ? plain ? 'Needs your breathing signal' : 'Needs chest breath signal'
      : globalLens === 'INTUITIVE'
      ? ui.phaseDeg > 0
        ? 'Heart rhythm runs ahead of breath'
        : 'Heart rhythm follows breath'
      : ui.phaseDeg > 0
      ? 'RR leads respiration'
      : 'RR lags respiration';

  let coachingCue: string;
  if (ui.source !== 'CHEST_ACC') {
    coachingCue =
      globalLens === 'INTUITIVE'
        ? 'Wear the chest strap and sit still. The sync score appears after about 30 seconds of calm breathing.'
        : 'No chest-wall respiration found. CPC needs ≥ 32 s of accelerometer breath plus RR before a value is reported.';
  } else if (locked) {
    coachingCue =
      globalLens === 'INTUITIVE'
        ? 'Your heart and breath are moving together. Keep the same easy pace.'
        : globalLens === 'FRONTIER'
        ? `Entrainment held above ${lockThreshold}% with a stable phase attractor. Sustain the driving frequency.`
        : `CPC ≥ ${lockThreshold}% with phase consistency ≥ 50% for 5 s. Hold the current respiratory rate.`;
  } else {
    coachingCue =
      globalLens === 'INTUITIVE'
        ? `Breathe slowly and evenly, around 6 breaths a minute, until the loop repeats in the same place (target ${lockThreshold}%).`
        : `Slow, regular breathing near 0.1 Hz raises coherence at the respiratory peak (target ≥ ${lockThreshold}%). A repeating, stable loop matters more than its shape.`;
  }

  const canLog = ui.source === 'CHEST_ACC' && ui.cpc !== null && ui.confidence !== 'LOW';
  const logToMemory = () => {
    const tr = engineRef.current.trend.slice(-15).filter(Number.isFinite);
    if (!canLog || tr.length === 0) return;
    const settled = tr.reduce((s, v) => s + v, 0) / tr.length;
    appendCoherenceSession({
      bpm: ui.bpm || 0,
      rmssd: ui.rmssd || 0,
      coherenceScore: Math.round(settled),
      syntropyIndex: ui.stability ?? 0,
      breathCadenceBpm: ui.breathBpm ?? 0,
      captureMode: 'settled',
      note: `Cardiopulmonary · CPC ${Math.round(settled)}% (15 s avg) · phase ${ui.phaseDeg ?? '—'}° · consistency ${
        ui.stability ?? '—'
      }% · ${ui.confidence.toLowerCase()} confidence`
    });
    setLoggedAt(Date.now());
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Breath & Heart Lock' : 'Cardio-Pulmonary Phase Lock'}
      subtitle={plain ? `Does your heartbeat follow your breathing? · ${locked ? 'In sync' : 'Settling in'}` : `Breath × RR Orbit · CPC · Phase Gauge · ${locked ? 'Locked' : 'Aligning'}`}
      icon={<InfinityIcon className="w-4 h-4 text-cyan-400" />}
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
          label={globalLens === 'INTUITIVE' ? 'Sync' : 'CPC'}
          value={cpcText}
          unit={ui.cpc === null ? '' : '%'}
          accentColor={accent}
        />
      }
      coachingPrefix={locked ? (plain ? 'In sync' : 'Phase locked') : plain ? 'Settling in' : 'Aligning'}
      coachingAccentColor={accent}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={`inline-flex items-center p-0.5 rounded-lg border ${
              isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            {(
              [
                { key: 'ARX', label: plain ? 'Breath Split' : 'Baselli ARX Split', icon: Activity },
                { key: 'ORBIT', label: plain ? 'Loop' : 'Classic Orbit', icon: InfinityIcon },
                { key: 'SPECTRUM', label: plain ? 'Sync Chart' : 'CPC Spectrum', icon: Activity },
                { key: 'GAUGE', label: plain ? 'Timing Dial' : 'Phase Gauge', icon: Gauge }
              ] as const
            ).map(tab => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setView(tab.key)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    view === tab.key
                      ? isDarkMode
                        ? 'bg-slate-800 text-amber-300'
                        : 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon size={11} />
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <ActionRangeControl
              label={plain ? 'Sync goal' : 'Lock'}
              value={lockThreshold}
              min={45}
              max={85}
              step={5}
              valueLabel={`${lockThreshold}%`}
              onChange={setLockThreshold}
              accent="amber"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={chimeOn}
              onClick={toggleChime}
              icon={chimeOn ? <Bell size={11} /> : <BellOff size={11} />}
              label={chimeOn ? 'Chime on' : 'Chime off'}
              title={plain ? 'Soft chime when you get in sync (off by default)' : 'Soft chime when lock is reached (off by default)'}
              accent="violet"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={isFrozen}
              onClick={() => setIsFrozen(v => !v)}
              icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
              label={isFrozen ? 'Resume' : plain ? 'Pause' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-400">
          <span className={confColor.split(' ')[0]}>
            {plain
              ? ui.confidence === 'NONE' ? 'No reading yet' : `Reading is ${ui.confidence === 'HIGH' ? 'solid' : ui.confidence === 'MEDIUM' ? 'fair' : 'rough'}`
              : ui.confidence === 'NONE' ? 'NO DATA' : `${ui.confidence} CONFIDENCE`}
            {!plain && ui.segments > 0 ? ` · ${ui.segments} seg` : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span>{plain ? 'Breathing from' : 'Source'}: {sourceLabel}</span>
          {arx?.ready && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-cyan-400">
                Resp-Coherent {Math.round(arx.respSharePct)}% (LF {Math.round(arx.lfRespSharePct)}%)
              </span>
              {arx.slowBreathMasqueradeFlag && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">Slow-Breath LF Entrainment (not sympathetic stress)</span>
                </>
              )}
              {arx.gatingWindow === 'EARLY_EXPIRATION_PEAK' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400">Early-Expiration Baroreflex Peak</span>
                </>
              )}
            </>
          )}
        </div>

        <div
          className={`w-full h-60 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Cardio-pulmonary breath and RR phase orbit, coupling spectrum and phase gauge"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={copy.cpc}
            value={cpcText}
            unit={ui.cpc === null ? '' : '%'}
            sublabel={copy.cpcSub}
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.stability}
            value={ui.stability === null ? '—' : ui.stability}
            unit={ui.stability === null ? '' : '%'}
            sublabel={copy.stabilitySub}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.phase}
            value={phaseText}
            unit={ui.phaseDeg === null ? '' : '°'}
            sublabel={phaseSub}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.rate}
            value={ui.breathBpm === null ? '—' : ui.breathBpm}
            unit={ui.breathBpm === null ? '' : '/min'}
            sublabel={
              ui.hfcLfc === null
                ? plain ? 'breaths a minute' : `RR ${ui.bpm ? Math.round(60000 / ui.bpm) : Math.round(rr)} ms`
                : plain ? 'breaths a minute' : `HFC/LFC ${ui.hfcLfc}`
            }
            accentColor="#a78bfa"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Track 4: Galletly & Larsen n:1 Integer Phase-Locking + Dornhorst Pulmonary Hydraulic Capacitance Lag */}
        {diagnostics?.cardioPulmonary && (
          <div
            className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
              isDarkMode ? 'bg-slate-900/45 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <span>
              <strong className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}>
                Galletly–Larsen {diagnostics.cardioPulmonary.lockingRatioLabel} Lock:
              </strong>{' '}
              {diagnostics.cardioPulmonary.ready
                ? `${Math.round(diagnostics.cardioPulmonary.phaseLockIndex * 100)}% (n = ${diagnostics.cardioPulmonary.integerN}:1)`
                : 'Warming up…'}
            </span>
            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
              Dornhorst Hydraulic Lag:{' '}
              <strong
                className={
                  diagnostics.cardioPulmonary.dornhorstLagBeats >= 1.8 &&
                  diagnostics.cardioPulmonary.dornhorstLagBeats <= 3.5
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }
              >
                {diagnostics.cardioPulmonary.dornhorstLagBeats.toFixed(1)} beats ({diagnostics.cardioPulmonary.dornhorstLagSec.toFixed(1)} s)
              </strong>{' '}
              ({diagnostics.cardioPulmonary.dornhorstLagBeats >= 1.8 && diagnostics.cardioPulmonary.dornhorstLagBeats <= 3.5
                ? '2–3 beat pulmonary capacitance normal'
                : 'shifted transit lag'})
            </span>
          </div>
        )}

        <div className="flex items-center justify-end">
          <ActionToggleButton
            active={loggedAt !== null}
            onClick={logToMemory}
            disabled={!canLog}
            icon={loggedAt !== null ? <Check size={11} /> : <BookmarkPlus size={11} />}
            label={loggedAt !== null ? (plain ? 'Saved · save again' : 'Logged · log again') : plain ? 'Save to Calm Journal' : 'Log to Coherence Memory'}
            title={plain ? (canLog ? 'Save your last 15 seconds' : 'Needs a steady breathing reading first') : canLog ? 'Save a 15 s settled snapshot' : 'Needs a chest-breath CPC with medium or high confidence'}
            accent="emerald"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          laymanTitle="Do your heart and breath move together?"
          laymanBody="Each breath in gently speeds your heart up, and each breath out slows it down. This module watches your chest rise and fall and checks how closely your heartbeat follows. Slow, even breathing (about 6 a minute) usually brings them into step."
          laymanTakeaway="Look for a loop that keeps repeating in the same place and a sync score that stays steady."
          classicalTitle="Cardiopulmonary Coupling (Welch MSC, RR × chest respiration)"
          classicalBody="Chest accelerometer respiration and beat-to-beat RR are resampled to a common 4 Hz grid, zero-phase bandpassed (0.05–0.5 Hz) and compared over a 60 s window using 16 s Hann segments with 50% overlap. CPC is the magnitude-squared coherence at the respiratory peak; nothing is reported with fewer than 3 segments, because MSC is biased toward 1 with few averages. Phase consistency is the mean resultant length of the RR–respiration cross-spectral phase across segments."
          classicalFormula="C_xy(f) = |S_xy(f)|² / (S_xx(f) · S_yy(f)),  R = |⟨e^{iφ_k}⟩|"
          frontierTitle="Cardiorespiratory Phase Entrainment"
          frontierBody="A persistent phase relationship between respiratory drive and cardiac timing is read here as entrainment onto a shared attractor. Stability of the phase offset, rather than any specific angle, marks a well-coupled state."
          frontierCitation="Thomas et al. (2005) Sleep — ECG-based Cardiopulmonary Coupling Spectrogram"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
