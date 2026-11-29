import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Droplet,
  Sliders,
  Lock,
  X,
  Camera,
  CameraOff,
  Vibrate,
  VibrateOff,
  Save,
  Trash2,
  AlertTriangle
} from 'lucide-react';
import { DiagnosticsMetrics, HemodynamicMetrics, SanitizerReport } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import { readPpgWindow } from '../../services/ppgBus';
import { BaselliClosedLoopPanel } from './research/ResearchTelemetryStrips';

interface VascularTransitModuleProps {
  id: string;
  index: number;
  metrics: HemodynamicMetrics;
  diagnostics?: DiagnosticsMetrics;
  sanitizerReport?: SanitizerReport;
  isCameraActive?: boolean;
  mlConfidence?: number;
  /** sys <= 0 clears the anchor; anchorPtt pins the reference PTT. */
  onCalibrate?: (sys: number, dia: number, anchorPtt?: number) => void;
  onToggleCamera?: () => void;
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

// --- Constants -------------------------------------------------------------
const SCOPE_WINDOW_MS = 5000;
const ARTERIAL_PATH_M = 0.9; // assumed heart-to-fingertip arterial path length
const MIN_SQI = 50; // below this, readouts are gated as "insufficient signal"
const CAL_SETTLE_SEC = 10;
const CAL_STALE_DAYS = 7;
const ANCHOR_KEY = 'heart.vascular.cuffAnchor.v1';
const LOG_KEY = 'heart.vascular.readings.v1';
const HAPTIC_KEY = 'heart.vascular.haptics.v1';
const MAX_LOG = 50;

interface CuffAnchor {
  sys: number;
  dia: number;
  ptt: number;
  ts: number;
}

interface VascularReading {
  ts: number;
  ptt: number;
  pat: number;
  pwv: number;
  sys: number;
  dia: number;
  sqi: number;
  calibrated: boolean;
}

const safe = (n: number | undefined, fb = 0) => (typeof n === 'number' && Number.isFinite(n) ? n : fb);

const readJson = <T,>(key: string, fb: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fb;
  } catch {
    return fb;
  }
};
const writeJson = (key: string, val: unknown) => {
  try {
    if (val === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(val));
  } catch {
    /* storage unavailable */
  }
};

const pwvBand = (pwv: number, intuitive: boolean) => {
  if (pwv <= 0) return intuitive ? 'Waiting for pulse' : 'Awaiting PTT';
  if (pwv < 7) return intuitive ? 'Flexible vessels' : 'Compliant range';
  if (pwv < 10) return intuitive ? 'Typical flexibility' : 'Typical range';
  return intuitive ? 'Stiffer than usual' : 'Elevated wave speed';
};

// --- Fiducial detection for the scope overlay (display only) ---------------
interface BeatMarks {
  foot: { t: number; v: number } | null;
  peak: { t: number; v: number };
  notch: { t: number; v: number } | null;
}

function detectBeatMarks(t: number[], v: number[]): BeatMarks[] {
  const n = t.length;
  if (n < 20) return [];
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (v[i] < lo) lo = v[i];
    if (v[i] > hi) hi = v[i];
  }
  const thresh = lo + (hi - lo) * 0.55;
  const marks: BeatMarks[] = [];
  let lastPeakT = -Infinity;
  for (let i = 1; i < n - 1; i++) {
    if (v[i] < thresh) continue;
    let isMax = true;
    for (let j = i - 1; j >= 0 && t[i] - t[j] <= 200; j--) if (v[j] > v[i]) { isMax = false; break; }
    if (!isMax) continue;
    for (let j = i + 1; j < n && t[j] - t[i] <= 200; j++) if (v[j] >= v[i]) { isMax = false; break; }
    if (!isMax || t[i] - lastPeakT < 300) continue;
    lastPeakT = t[i];

    // Foot: intersecting tangent (min before peak x steepest upstroke)
    let minIdx = i;
    for (let j = i - 1; j >= 0 && t[i] - t[j] <= 450; j--) if (v[j] < v[minIdx]) minIdx = j;
    let foot: BeatMarks['foot'] = null;
    if (minIdx < i - 1) {
      let best = 0;
      let bi = -1;
      for (let j = minIdx; j < i; j++) {
        const dt = t[j + 1] - t[j];
        if (dt <= 0) continue;
        const s = (v[j + 1] - v[j]) / dt;
        if (s > best) { best = s; bi = j; }
      }
      if (bi >= 0) {
        const mx = (t[bi] + t[bi + 1]) / 2;
        const my = (v[bi] + v[bi + 1]) / 2;
        const ft = Math.max(t[minIdx], Math.min(t[i], mx - (my - v[minIdx]) / best));
        foot = { t: ft, v: v[minIdx] };
      }
    }

    // Dicrotic notch: first local minimum 60-350 ms after the peak that still sits on the
    // downslope (above 15% of pulse height), so baseline ripple is never mislabeled.
    let notch: BeatMarks['notch'] = null;
    const base = foot ? foot.v : v[minIdx];
    const floor = base + (v[i] - base) * 0.15;
    for (let j = i + 1; j < n - 1 && t[j] - t[i] <= 350; j++) {
      if (t[j] - t[i] < 60) continue;
      if (v[j] < floor) break;
      if (v[j] <= v[j - 1] && v[j] < v[j + 1]) { notch = { t: t[j], v: v[j] }; break; }
    }
    marks.push({ foot, peak: { t: t[i], v: v[i] }, notch });
  }
  return marks;
}

export const VascularTransitModule: React.FC<VascularTransitModuleProps> = ({
  id,
  index,
  metrics,
  diagnostics,
  sanitizerReport,
  isCameraActive = false,
  mlConfidence = 0,
  onCalibrate,
  onToggleCamera,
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
  const isFrontier = globalLens === 'FRONTIER';

  const [showCalibrate, setShowCalibrate] = useState(false);
  const [calSys, setCalSys] = useState(120);
  const [calDia, setCalDia] = useState(80);
  const [anchor, setAnchor] = useState<CuffAnchor | null>(() => readJson<CuffAnchor | null>(ANCHOR_KEY, null));
  const [hapticsOn, setHapticsOn] = useState<boolean>(() => readJson<boolean>(HAPTIC_KEY, false));
  const [readings, setReadings] = useState<VascularReading[]>(() => readJson<VascularReading[]>(LOG_KEY, []));
  const [confirmClearLog, setConfirmClearLog] = useState(false);
  const [goodSignalSec, setGoodSignalSec] = useState(0);

  const pat = safe(metrics.patMs);
  const ptt = safe(metrics.pttMs);
  const pep = safe(metrics.pepMs);
  const sys = safe(metrics.estSys, 120);
  const dia = safe(metrics.estDia, 80);
  const sqi = safe(metrics.ppgSignalQuality);
  const perfusion = safe(metrics.perfusionIndex);
  const rejectedPct = safe(metrics.rejectedBeatPct);
  const conf = safe(mlConfidence);
  const pttBeats = metrics.pttBeats || [];
  const isCalibrated = metrics.calibrationStatus === 'CALIBRATED';
  const isIdle = pat <= 0;
  const signalOk = !isIdle && sqi >= MIN_SQI;
  const pwv = ptt > 0 ? ARTERIAL_PATH_M / (ptt / 1000) : 0;
  const cameraState = metrics.cameraState || 'OFF';

  // Restore a saved cuff anchor into the engine once on mount.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    if (anchor && !isCalibrated) onCalibrate?.(anchor.sys, anchor.dia, anchor.ptt);
  }, [anchor, isCalibrated, onCalibrate]);

  // Track continuous seconds of good signal (gates calibration).
  const signalOkRef = useRef(signalOk);
  signalOkRef.current = signalOk;
  useEffect(() => {
    if (!isPowered) return;
    const iv = window.setInterval(() => {
      setGoodSignalSec(s => (signalOkRef.current ? Math.min(s + 1, 999) : 0));
    }, 1000);
    return () => window.clearInterval(iv);
  }, [isPowered]);

  // Haptic tick once per accepted beat, opt-in only.
  const lastBeatCountRef = useRef(pttBeats.length);
  useEffect(() => {
    const changed = pttBeats.length !== lastBeatCountRef.current;
    lastBeatCountRef.current = pttBeats.length;
    if (changed && hapticsOn && isCameraActive && navigator.vibrate) navigator.vibrate(5);
  }, [pttBeats.length, pttBeats[pttBeats.length - 1], hapticsOn, isCameraActive]);

  const toggleHaptics = () => {
    setHapticsOn(h => {
      writeJson(HAPTIC_KEY, !h);
      return !h;
    });
  };

  const anchorAgeDays = anchor ? (Date.now() - anchor.ts) / 86400000 : 0;
  const anchorStale = anchor !== null && anchorAgeDays > CAL_STALE_DAYS;
  const canLock =
    goodSignalSec >= CAL_SETTLE_SEC &&
    ptt > 0 &&
    calSys >= 70 && calSys <= 220 &&
    calDia >= 40 && calDia <= 140 &&
    calSys > calDia;

  const lockAnchor = () => {
    if (!canLock) return;
    const next: CuffAnchor = { sys: calSys, dia: calDia, ptt, ts: Date.now() };
    onCalibrate?.(next.sys, next.dia, next.ptt);
    writeJson(ANCHOR_KEY, next);
    setAnchor(next);
    setShowCalibrate(false);
  };

  const clearAnchor = () => {
    onCalibrate?.(0, 0);
    writeJson(ANCHOR_KEY, null);
    setAnchor(null);
  };

  const saveReading = () => {
    if (!signalOk) return;
    const r: VascularReading = {
      ts: Date.now(),
      ptt: Math.round(ptt),
      pat: Math.round(pat),
      pwv: Math.round(pwv * 10) / 10,
      sys: Math.round(sys),
      dia: Math.round(dia),
      sqi: Math.round(sqi),
      calibrated: isCalibrated
    };
    const next = [r, ...readings].slice(0, MAX_LOG);
    writeJson(LOG_KEY, next);
    setReadings(next);
  };

  const deleteReading = (ts: number) => {
    const next = readings.filter(r => r.ts !== ts);
    writeJson(LOG_KEY, next);
    setReadings(next);
  };

  const clearLog = () => {
    if (!confirmClearLog) {
      setConfirmClearLog(true);
      window.setTimeout(() => setConfirmClearLog(false), 4000);
      return;
    }
    writeJson(LOG_KEY, null);
    setReadings([]);
    setConfirmClearLog(false);
  };

  // --- Live scope (reads the per-sample PPG bus, not the per-beat snapshot) ---
  const liveRef = useRef({ isCameraActive, isDarkMode, cameraState, isIntuitive });
  liveRef.current = { isCameraActive, isDarkMode, cameraState, isIntuitive };
  const scaleRef = useRef<{ lo: number; hi: number } | null>(null);
  const marksCacheRef = useRef<{ key: number; marks: BeatMarks[] }>({ key: -1, marks: [] });

  const handleScopeDraw = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { isCameraActive: camOn, isDarkMode: dark, cameraState: camState, isIntuitive: intuitive } = liveRef.current;
    ctx.clearRect(0, 0, width, height);
    const padX = 12;
    const padTop = 22;
    const padBot = 14;
    const plotW = width - padX * 2;
    const plotH = height - padTop - padBot;
    const muted = dark ? '#94a3b8' : '#475569';

    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.07)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const x = padX + (plotW * i) / 5;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();
    }

    const win = readPpgWindow(SCOPE_WINDOW_MS + 500);
    const now = performance.now();
    const fresh = win.t.length > 10 && now - win.latestPerf < 2000;

    if (!fresh) {
      scaleRef.current = null;
      const cx = width / 2;
      const cy = padTop + plotH / 2;
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.2)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        camOn
          ? intuitive ? 'Cover the back camera and its light with one fingertip' : 'Cover the rear camera and flash with a fingertip'
          : intuitive
            ? 'Turn on the camera or try the demo to see your pulse'
            : 'Start Camera PPG or run the simulator for optical PPG',
        cx,
        height - 8
      );
      ctx.textAlign = 'left';
      return;
    }

    // Smooth right edge: extrapolate up to 150 ms past the newest sample.
    const rightT = win.latestT + Math.min(150, Math.max(0, now - win.latestPerf));
    const leftT = rightT - SCOPE_WINDOW_MS;

    // Eased autoscale (time constant ~1.5 s) so amplitude never jumps.
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < win.v.length; i++) {
      if (win.t[i] < leftT) continue;
      if (win.v[i] < lo) lo = win.v[i];
      if (win.v[i] > hi) hi = win.v[i];
    }
    const span = Math.max(0.01, hi - lo);
    const tLo = lo - span * 0.12;
    const tHi = hi + span * 0.12;
    if (!scaleRef.current) scaleRef.current = { lo: tLo, hi: tHi };
    else {
      const k = 1 - Math.exp(-Math.max(0, dt) / 1.5);
      scaleRef.current.lo += (tLo - scaleRef.current.lo) * k;
      scaleRef.current.hi += (tHi - scaleRef.current.hi) * k;
    }
    const sLo = scaleRef.current.lo;
    const sHi = Math.max(sLo + 0.01, scaleRef.current.hi);
    const xOf = (t: number) => padX + ((t - leftT) / SCOPE_WINDOW_MS) * plotW;
    const yOf = (v: number) => padTop + plotH - ((v - sLo) / (sHi - sLo)) * plotH;

    ctx.save();
    ctx.beginPath();
    ctx.rect(padX, 0, plotW, height);
    ctx.clip();

    const trace = '#f43f5e';
    const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    grad.addColorStop(0, 'rgba(244, 63, 94, 0.18)');
    grad.addColorStop(1, 'rgba(244, 63, 94, 0)');

    ctx.beginPath();
    let started = false;
    let firstX = padX;
    let lastX = padX;
    for (let i = 0; i < win.t.length; i++) {
      const x = xOf(win.t[i]);
      const y = yOf(win.v[i]);
      if (!started) { ctx.moveTo(x, y); firstX = x; started = true; } else ctx.lineTo(x, y);
      lastX = x;
    }
    ctx.lineTo(lastX, padTop + plotH);
    ctx.lineTo(firstX, padTop + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < win.t.length; i++) {
      const x = xOf(win.t[i]);
      const y = yOf(win.v[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = trace;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Fiducials: recompute only when a new sample arrives.
    if (marksCacheRef.current.key !== win.latestT) {
      marksCacheRef.current = { key: win.latestT, marks: detectBeatMarks(win.t, win.v) };
    }
    const marks = marksCacheRef.current.marks;

    // R-peaks + PAT bracket (R -> next foot)
    let lastBracket: { x0: number; x1: number; ms: number } | null = null;
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.35)' : 'rgba(2, 132, 199, 0.35)';
    for (const r of win.rPeaks) {
      if (r < leftT || r > rightT) continue;
      const x = xOf(r);
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();
      const foot = marks.find(m => m.foot && m.foot.t - r > 50 && m.foot.t - r < 600)?.foot;
      if (foot) lastBracket = { x0: x, x1: xOf(foot.t), ms: foot.t - r };
    }
    ctx.setLineDash([]);

    for (const m of marks) {
      if (m.foot) {
        ctx.fillStyle = '#2dd4bf';
        ctx.beginPath();
        ctx.arc(xOf(m.foot.t), yOf(m.foot.v), 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fda4af';
      ctx.beginPath();
      ctx.arc(xOf(m.peak.t), yOf(m.peak.v), 2.5, 0, Math.PI * 2);
      ctx.fill();
      if (m.notch) {
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(xOf(m.notch.t), yOf(m.notch.v), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (lastBracket) {
      const y = padTop + plotH + 6;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(lastBracket.x0, y - 4);
      ctx.lineTo(lastBracket.x0, y);
      ctx.lineTo(lastBracket.x1, y);
      ctx.lineTo(lastBracket.x1, y - 4);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(intuitive ? `${Math.round(lastBracket.ms)} ms` : `PAT ${Math.round(lastBracket.ms)}`, (lastBracket.x0 + lastBracket.x1) / 2, y - 6);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    // Legend + source
    ctx.font = '10px monospace';
    ctx.fillStyle = muted;
    ctx.fillText(intuitive ? 'Pulse wave at your fingertip' : 'Optical PPG volume pulse', padX + 2, 13);
    const legend: [string, string][] = intuitive
      ? [['#2dd4bf', 'start'], ['#fda4af', 'top'], ['#fbbf24', 'bounce'], ['#38bdf8', 'beat']]
      : [['#2dd4bf', 'foot'], ['#fda4af', 'peak'], ['#fbbf24', 'notch'], ['#38bdf8', 'R']];
    ctx.textAlign = 'right';
    let lx = width - padX;
    const src = camOn ? (intuitive ? 'camera' : `CAM · ${camState}`) : intuitive ? 'demo' : 'SIM';
    ctx.fillStyle = muted;
    ctx.fillText(src, lx, 13);
    lx -= ctx.measureText(src).width + 10;
    for (let i = legend.length - 1; i >= 0; i--) {
      const [c, l] = legend[i];
      ctx.fillStyle = muted;
      ctx.fillText(l, lx, 13);
      lx -= ctx.measureText(l).width + 4;
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(lx - 2, 10, 2.5, 0, Math.PI * 2);
      ctx.fill();
      lx -= 10;
    }
    ctx.textAlign = 'left';
  };

  // --- Beat-to-beat PTT trend (redrawn only when a beat lands) ---
  const trendKey = `${pttBeats.length}:${pttBeats[pttBeats.length - 1] ?? 0}:${isDarkMode}:${anchor?.ptt ?? 0}:${isIntuitive}`;
  const trendData = useMemo(() => ({ beats: pttBeats, ref: isCalibrated ? safe(metrics.calibrationPttMs) : 0 }), [trendKey, isCalibrated]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleTrendDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { beats, ref } = trendData;
    ctx.clearRect(0, 0, width, height);
    const padL = 34;
    const padR = 8;
    const padY = 10;
    const w = width - padL - padR;
    const h = height - padY * 2;
    const muted = isDarkMode ? '#64748b' : '#64748b';
    ctx.font = '9px monospace';
    if (beats.length < 2) {
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.fillText(isIntuitive ? 'Your pulse travel time shows up here after a few beats' : 'Beat-to-beat PTT trend appears after a few beats', width / 2, height / 2 + 3);
      ctx.textAlign = 'left';
      return;
    }
    let lo = Math.min(...beats, ref > 0 ? ref : Infinity);
    let hi = Math.max(...beats, ref > 0 ? ref : -Infinity);
    const pad = Math.max(5, (hi - lo) * 0.15);
    lo -= pad;
    hi += pad;
    const xOf = (i: number) => padL + (i / 59) * w;
    const yOf = (v: number) => padY + h - ((v - lo) / (hi - lo)) * h;

    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(hi)}`, padL - 4, padY + 6);
    ctx.fillText(`${Math.round(lo)}`, padL - 4, padY + h);
    ctx.textAlign = 'left';

    if (ref > 0) {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.6)';
      ctx.beginPath();
      ctx.moveTo(padL, yOf(ref));
      ctx.lineTo(padL + w, yOf(ref));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.85)';
      ctx.fillText(isIntuitive ? 'your cuff reading' : 'cuff ref', padL + 4, yOf(ref) - 3);
    }

    const offset = 60 - beats.length;
    ctx.beginPath();
    beats.forEach((b, i) => {
      const x = xOf(i + offset);
      const y = yOf(b);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    const lastB = beats[beats.length - 1];
    ctx.fillStyle = '#2dd4bf';
    ctx.beginPath();
    ctx.arc(xOf(59), yOf(lastB), 2.5, 0, Math.PI * 2);
    ctx.fill();
  };

  // --- Derived UI state ---
  const pttColor = !signalOk ? '#94a3b8' : ptt < 140 ? '#fbbf24' : '#2dd4bf';
  const sqiColor = sqi >= 70 ? '#2dd4bf' : sqi >= MIN_SQI ? '#fbbf24' : '#f87171';
  const placementStep = !isCameraActive ? -1 : cameraState === 'COVER_LENS' ? 0 : cameraState === 'MEASURING' && sqi >= MIN_SQI ? 2 : 1;
  const steps = isIntuitive
    ? ['Cover lens & flash', 'Hold still', 'Reading your pulse']
    : ['Cover lens', 'Acquiring (hold still)', 'Measuring'];

  const btnBase = 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0';
  const btnIdle = isDarkMode
    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
    : 'bg-slate-100 border-slate-300 text-slate-800 hover:border-slate-400';

  const statusLine = metrics.thermalState === 'COOLING'
    ? isIntuitive ? 'Phone light is cooling down' : 'Torch thermal guard active'
    : isIntuitive
      ? signalOk
        ? `Signal is clear${isCalibrated ? ' · matched to your cuff' : ''}`
        : 'Waiting for a clear pulse signal'
      : `SQI ${Math.round(sqi)}% · PI ${perfusion.toFixed(1)}% · PEP ${Math.round(pep)} ms · Model ${Math.round(conf)}%${rejectedPct > 0 ? ` · ${Math.round(rejectedPct)}% beats rejected` : ''}`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Pulse Speed Check', empirical: 'Vascular Transit & Optical PPG' }}
      subtitle={
        isIntuitive
          ? `How fast your pulse travels · ${isCalibrated ? 'Matched to your cuff' : 'Not matched to a cuff yet'}`
          : isFrontier
            ? `Hydraulic arterial resonance · ${metrics.calibrationStatus}`
            : `Pulse Transit Time (PTT) · ${metrics.calibrationStatus}`
      }
      icon={<Droplet className="w-4 h-4 text-rose-400" />}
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
        <span className="text-[11px] font-mono tabular-nums" style={{ color: pttColor }}>
          {isIdle ? (isIntuitive ? 'Off' : 'Standby') : !signalOk ? (isIntuitive ? 'Weak signal' : 'Low signal') : isIntuitive ? `${Math.round(ptt)} ms` : `PTT ${Math.round(ptt)} ms`}
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-mono text-slate-400 tabular-nums min-w-0">{statusLine}</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onToggleCamera && (
              <button
                type="button"
                onClick={onToggleCamera}
                className={`${btnBase} ${isCameraActive ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 hover:bg-rose-500/25' : btnIdle}`}
                aria-pressed={isCameraActive}
              >
                {isCameraActive ? <CameraOff size={12} /> : <Camera size={12} />}
                <span>{isCameraActive ? (isIntuitive ? 'Stop camera' : 'Stop Camera PPG') : isIntuitive ? 'Use camera' : 'Start Camera PPG'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleHaptics}
              className={`${btnBase} ${hapticsOn ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300' : btnIdle}`}
              aria-pressed={hapticsOn}
              title={
                hapticsOn
                  ? isIntuitive ? 'Buzz on each beat is on (tap to stop)' : 'Beat haptics on (tap to mute)'
                  : isIntuitive ? 'Buzz on each beat is off (tap to turn on)' : 'Beat haptics off (tap to enable)'
              }
            >
              {hapticsOn ? <Vibrate size={12} /> : <VibrateOff size={12} />}
              <span>{hapticsOn ? (isIntuitive ? 'Buzz on' : 'Haptics On') : isIntuitive ? 'Buzz off' : 'Haptics Off'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCalibrate(s => !s)}
              className={`${btnBase} ${isCalibrated ? (anchorStale ? 'bg-amber-500/15 border-amber-500/50 text-amber-300' : 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300') : btnIdle}`}
            >
              {isCalibrated ? <Lock size={11} /> : <Sliders size={11} />}
              <span>{isCalibrated ? (isIntuitive ? 'Redo cuff match' : 'Recalibrate Cuff') : isIntuitive ? 'Match to a cuff' : 'Calibrate Cuff'}</span>
            </button>
          </div>
        </div>

        {/* Camera placement guide + signal quality */}
        {isCameraActive && (
          <div className={`rounded-lg border p-3 flex flex-col gap-2.5 ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex flex-wrap items-center gap-1.5">
              {steps.map((label, i) => (
                <span
                  key={label}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium border ${
                    i === placementStep
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                      : i < placementStep
                        ? 'border-emerald-500/40 text-emerald-400'
                        : isDarkMode ? 'border-slate-700 text-slate-500' : 'border-slate-300 text-slate-500'
                  }`}
                >
                  {i + 1}. {label}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-slate-400 w-24 shrink-0">{isIntuitive ? 'Signal clarity' : 'Signal quality'}</span>
              <div className={`flex-1 h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(2, Math.min(100, sqi))}%`, background: sqiColor }} />
              </div>
              <span className="text-[11px] font-mono tabular-nums w-10 text-right" style={{ color: sqiColor }}>{Math.round(sqi)}%</span>
            </div>
          </div>
        )}

        {/* Stale anchor warning */}
        {anchorStale && isCalibrated && (
          <div className="flex items-center gap-2 text-[11px] text-amber-300">
            <AlertTriangle size={12} />
            <span>
              {isIntuitive
                ? `Your cuff match is ${Math.floor(anchorAgeDays)} days old. Take a new cuff reading and match it again.`
                : `Cuff anchor is ${Math.floor(anchorAgeDays)} days old. Recalibrate against a cuff reading.`}
            </span>
          </div>
        )}

        {/* Schäfer & Vagedes Optical PRV vs. ECG HRV Divergence Guardrail */}
        {sanitizerReport?.prvDivergenceFlag && (
          <div
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              isDarkMode
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-800'
            }`}
          >
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span>
              {isIntuitive
                ? `Fingertip pulse timing is drifting from chest ECG (${sanitizerReport.prvDivergenceRatio.toFixed(2)}×). Stress or motion changes artery travel time, so rely on the chest strap for HRV.`
                : `Schäfer–Vagedes PRV/HRV Divergence Guardrail (${sanitizerReport.prvDivergenceRatio.toFixed(2)}×): peripheral PTT jitter is inflating optical pulse-rate variability relative to chest ECG RR. Prefer chest ECG for HF/RMSSD under stress or movement.`}
            </span>
          </div>
        )}

        {/* Calibration panel */}
        {showCalibrate && (
          <div className={`rounded-lg border p-3.5 flex flex-col gap-3 ${isDarkMode ? 'bg-slate-900/90 border-amber-500/40' : 'bg-amber-50 border-amber-200'}`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-400">{isIntuitive ? 'Match to a blood pressure cuff' : 'Reference cuff calibration'}</span>
              <button type="button" onClick={() => setShowCalibrate(false)} className="text-slate-400 hover:text-white" aria-label={isIntuitive ? 'Close' : 'Close calibration'}>
                <X size={13} />
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {isIntuitive
                ? `Measure your blood pressure with a normal cuff, type in the two numbers, then press Save while your finger is on the camera. It needs ${CAL_SETTLE_SEC} seconds of clear signal first.`
                : `Take a cuff reading, enter it, and lock it while the pulse signal is clear. The lock needs ${CAL_SETTLE_SEC} s of good signal so the reference PTT is stable.`}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {([[isIntuitive ? 'Top number' : 'Systolic (mmHg)', calSys, setCalSys, 70, 220], [isIntuitive ? 'Bottom number' : 'Diastolic (mmHg)', calDia, setCalDia, 40, 140]] as const).map(([label, val, set, min, max]) => (
                <label key={label} className="text-[11px] font-mono text-slate-400 flex flex-col gap-1">
                  {label}
                  <input
                    type="number"
                    min={min}
                    max={max}
                    value={val}
                    onChange={e => set(parseInt(e.target.value, 10) || 0)}
                    className={`px-2.5 py-1.5 rounded border font-mono text-sm ${isDarkMode ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
                  />
                </label>
              ))}
            </div>
            <div className="text-[11px] font-mono tabular-nums" style={{ color: goodSignalSec >= CAL_SETTLE_SEC ? '#34d399' : '#94a3b8' }}>
              {isIntuitive
                ? `Clear signal ${Math.min(goodSignalSec, CAL_SETTLE_SEC)} of ${CAL_SETTLE_SEC} seconds`
                : `Good signal ${Math.min(goodSignalSec, CAL_SETTLE_SEC)}/${CAL_SETTLE_SEC} s${ptt > 0 ? ` · reference PTT ${Math.round(ptt)} ms` : ''}`}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={lockAnchor}
                disabled={!canLock}
                className="flex-1 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isIntuitive ? 'Save cuff match' : 'Lock reference anchor'}
              </button>
              {(anchor || isCalibrated) && (
                <button type="button" onClick={clearAnchor} className={`${btnBase} ${btnIdle}`}>
                  <Trash2 size={11} />
                  <span>{isIntuitive ? 'Remove' : 'Clear'}</span>
                </button>
              )}
            </div>
            {anchor && (
              <div className="text-[11px] font-mono text-slate-500">
                {isIntuitive
                  ? `Saved cuff match ${anchor.sys}/${anchor.dia} · ${new Date(anchor.ts).toLocaleDateString()}`
                  : `Saved anchor ${anchor.sys}/${anchor.dia} mmHg at PTT ${Math.round(anchor.ptt)} ms · ${new Date(anchor.ts).toLocaleDateString()}`}
              </div>
            )}
          </div>
        )}

        {/* Live PPG scope */}
        <div className={`w-full h-48 rounded-xl border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleScopeDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Your live pulse wave' : 'Live photoplethysmogram with foot, peak, notch and R-peak markers'}
          />
        </div>

        {/* Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Pulse travel time' : 'Pulse Transit (PTT)'}
            value={signalOk ? Math.round(ptt) : '--'}
            unit="ms"
            sublabel={isIdle ? (isIntuitive ? 'Waiting for your pulse' : 'Awaiting PPG') : !signalOk ? (isIntuitive ? 'Signal too weak' : 'Insufficient signal') : isIntuitive ? 'Heart to fingertip' : 'PAT − PEP'}
            accentColor={pttColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Beat to pulse' : 'Arrival (PAT)'}
            value={signalOk ? Math.round(pat) : '--'}
            unit="ms"
            sublabel={isIntuitive ? 'Heartbeat to pulse arrival' : 'R-peak to PPG foot'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Vessel flexibility' : 'Pulse Wave Velocity'}
            value={signalOk ? pwv.toFixed(1) : '--'}
            unit={isIntuitive ? 'm per sec' : 'm/s'}
            sublabel={signalOk ? pwvBand(pwv, isIntuitive) : isIntuitive ? 'Signal too weak' : 'Insufficient signal'}
            tooltip={
              isIntuitive
                ? 'How fast the pulse moves along your arm. Lower usually means softer, more flexible vessels. Best for watching your own trend.'
                : `Assumes a ${ARTERIAL_PATH_M} m heart-to-fingertip path. Trend use only.`
            }
            accentColor="#a78bfa"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Pressure trend' : 'Cuffless BP Trend'}
            value={signalOk ? `${Math.round(sys)}/${Math.round(dia)}` : '-- / --'}
            unit={isIntuitive ? undefined : 'mmHg'}
            sublabel={
              !signalOk
                ? isIntuitive ? 'Signal too weak' : 'Insufficient signal'
                : isCalibrated
                  ? isIntuitive ? 'Matched to your cuff' : 'Cuff-anchored trend'
                  : isIntuitive ? 'Rough guess (no cuff match)' : 'Uncalibrated proxy'
            }
            tooltip={isIntuitive ? 'A rough guess for watching trends. This is not a real blood pressure reading.' : 'Experimental trend estimate, not a medical blood pressure reading.'}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Signal clarity' : 'PPG Quality (SQI)'}
            value={isIdle && sqi <= 0 ? '--' : Math.round(sqi)}
            unit="%"
            sublabel={isIntuitive ? (sqi >= MIN_SQI ? 'Clear' : 'Noisy, hold still') : `Gate ≥ ${MIN_SQI}%`}
            accentColor={sqiColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Blood flow strength' : 'Perfusion Index'}
            value={perfusion > 0 ? perfusion.toFixed(1) : '--'}
            unit="%"
            sublabel={isIntuitive ? 'Warm hands read better' : 'AC/DC optical ratio'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Beat-to-beat PTT trend */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-400">{isIntuitive ? 'Pulse travel time, last 60 beats' : 'Beat-to-beat PTT (last 60 beats, ms)'}</span>
            <button
              type="button"
              onClick={saveReading}
              disabled={!signalOk}
              className={`${btnBase} ${btnIdle} disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <Save size={11} />
              <span>Save reading</span>
            </button>
          </div>
          <div className={`w-full h-20 rounded-lg border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
            <CanvasStage
              mode="ondemand"
              redrawKey={trendData}
              onDraw={handleTrendDraw}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Pulse travel time over the last 60 beats' : 'Beat-to-beat pulse transit time trend'}
            />
          </div>
        </div>

        {/* Saved readings */}
        {readings.length > 0 && (
          <div className={`rounded-lg border ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-[11px] font-medium text-slate-400">{isIntuitive ? 'Your saved readings' : 'Saved readings'} ({readings.length})</span>
              <button
                type="button"
                onClick={clearLog}
                className={`text-[11px] ${confirmClearLog ? 'text-rose-400 font-semibold' : 'text-slate-500 hover:text-slate-300'}`}
              >
                {confirmClearLog ? (isIntuitive ? 'Tap again to delete all' : 'Tap again to clear all') : isIntuitive ? 'Delete all' : 'Clear all'}
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto">
              {readings.slice(0, 20).map(r => (
                <div key={r.ts} className={`flex items-center gap-3 px-3 py-1.5 text-[11px] font-mono tabular-nums border-t ${isDarkMode ? 'border-slate-800/70 text-slate-300' : 'border-slate-200 text-slate-700'}`}>
                  <span className="text-slate-500 w-28 shrink-0 truncate">{new Date(r.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  <span>{isIntuitive ? `travel ${r.ptt} ms` : `PTT ${r.ptt}`}</span>
                  <span className="hidden sm:inline">{isIntuitive ? `speed ${r.pwv}` : `PWV ${r.pwv}`}</span>
                  <span>{r.sys}/{r.dia}{r.calibrated ? '' : '*'}</span>
                  <button type="button" onClick={() => deleteReading(r.ts)} className="ml-auto text-slate-500 hover:text-rose-400" aria-label="Delete reading">
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
            <div className="px-3 py-1.5 text-[10px] text-slate-500">{isIntuitive ? '* rough guess, not matched to a cuff' : '* uncalibrated proxy'}</div>
          </div>
        )}

        {diagnostics && <BaselliClosedLoopPanel metrics={diagnostics} />}

        <DualLensPanel
          laymanTitle="How fast your pulse travels"
          laymanBody="Each heartbeat sends a pressure wave down your arteries. The camera sees it arrive at your fingertip as a tiny change in skin color. The quicker it arrives, the stiffer or more tense your vessels are in that moment. Relaxed, flexible vessels slow the wave down."
          laymanTakeaway="Slower travel time usually means calmer, more flexible vessels. Watch the trend, not single numbers."
          classicalTitle="Moens-Korteweg Pulse Wave Velocity & PTT"
          classicalBody="PAT is measured from the ECG R-peak to the PPG foot (intersecting-tangent method), then PEP is subtracted to isolate arterial transit time. Outlier beats are rejected against a running median. Shorter PTT means faster pulse wave velocity and higher transient vascular tone. Cuffless pressure values are experimental trend proxies and need a validated cuff anchor; readouts are hidden below the signal-quality gate."
          classicalFormula="PTT = PAT − PEP   |   PWV = L / PTT = √(E · h / (2 · ρ · r))"
          frontierTitle="Hydrodynamic Arterial Resonance"
          frontierBody="Arterial compliance sets the reflection timing of every systolic pressure wave. The dicrotic notch marks the returning reflected wave, so shifts in its position relative to the foot track how vessel elasticity and vagal baroreflex feedback tune the arterial tree beat by beat."
          frontierCitation="Mukkamala et al. (2015) IEEE TBME — Cuffless BP Monitoring via PTT"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
