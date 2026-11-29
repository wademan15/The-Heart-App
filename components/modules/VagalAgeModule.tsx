import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Minus, Plus, Play, Square, Download, Trash2, ChevronDown, ChevronUp, X } from 'lucide-react';
import { VagalMetrics, VagalVisuals } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import {
  NORM_MAX_AGE,
  NORM_MIN_AGE,
  VagalAgeEntry,
  VagalSex,
  appendVagalEntry,
  clearVagalLog,
  deleteVagalEntry,
  expectedLnRmssd,
  lnRmssdAtPercentile,
  loadVagalLog,
  loadVagalProfile,
  percentileFromZ,
  personalBaseline,
  saveVagalProfile,
  vagalAgeFromLn,
  vagalLogToCsv,
  zScoreFor,
  getStratifiedAutonomicNorms
} from '../../services/vagalAgeNorms';

interface VagalAgeModuleProps {
  id: string;
  index: number;
  metrics: VagalMetrics;
  visuals?: VagalVisuals;
  sdnn?: number;
  alpha1?: number;
  sampEn?: number;
  userAge: number;
  setUserAge: (age: number) => void;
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

type InspectorKey = 'AGE' | 'ZSCORE' | 'LN_RMSSD' | null;
type ChartView = 'NORMS' | 'TREND';

interface LiveSample {
  t: number;
  ln: number;
  hr: number;
  valid: boolean;
}

const TICK_MS = 2000; // UI refresh cadence: slow on purpose (no fast-changing readouts)
const GHOST_TAU_S = 20; // EMA time constant for the live ghost marker
const READY_WINDOW_MS = 30000;
const DURATIONS = [120, 180, 300];

const LN_MIN = 2.0;
const LN_MAX = 4.8;
const MS_TICKS = [10, 20, 40, 80];

function statusFor(z: number) {
  if (z >= 1.0) return { label: 'Above Age Cohort', plain: 'Better than most your age', short: 'Strong', color: '#2dd4bf' };
  if (z >= -0.5) return { label: 'Within Healthy Norm', plain: 'Normal for your age', short: 'Typical', color: '#38bdf8' };
  if (z >= -1.5) return { label: 'Below Cohort Median', plain: 'A bit below average', short: 'Low-normal', color: '#fbbf24' };
  return { label: 'Low Vagal Reserve', plain: 'Low today', short: 'Low', color: '#f43f5e' };
}

function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function cv(arr: number[]): number {
  if (arr.length < 2) return 1;
  const mean = arr.reduce((s, v) => s + v, 0) / arr.length;
  if (mean <= 0) return 1;
  const sd = Math.sqrt(arr.reduce((s, v) => s + (v - mean) ** 2, 0) / (arr.length - 1));
  return sd / mean;
}

function formatAgo(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

function formatAge(age: number, bound: 'below' | 'above' | null): string {
  if (!isFinite(age)) return '--';
  if (bound === 'below') return `<${NORM_MIN_AGE + 2}`;
  if (bound === 'above') return `>${NORM_MAX_AGE - 5}`;
  return `${Math.round(age)}`;
}

export const VagalAgeModule: React.FC<VagalAgeModuleProps> = ({
  id,
  index,
  metrics,
  sdnn,
  alpha1,
  sampEn,
  userAge,
  setUserAge,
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
  const lens = globalLens; // 'INTUITIVE' | 'CLASSICAL' (Empirical) | 'FRONTIER'

  // ---------------------------------------------------------------- profile
  const [sex, setSex] = useState<VagalSex>(() => loadVagalProfile()?.sex ?? 'pooled');
  const profileLoadedRef = useRef(false);
  useEffect(() => {
    if (profileLoadedRef.current) return;
    profileLoadedRef.current = true;
    const p = loadVagalProfile();
    if (p && p.age !== userAge) setUserAge(p.age);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const updateAge = useCallback(
    (next: number) => {
      const a = Math.round(Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, next)));
      setUserAge(a);
      saveVagalProfile({ age: a, sex });
    },
    [setUserAge, sex]
  );
  const updateSex = useCallback(
    (s: VagalSex) => {
      setSex(s);
      saveVagalProfile({ age: userAge, sex: s });
    },
    [userAge]
  );
  const [ageDraft, setAgeDraft] = useState(String(userAge));
  useEffect(() => setAgeDraft(String(userAge)), [userAge]);

  // ---------------------------------------------------------------- live sampling
  const samplesRef = useRef<LiveSample[]>([]);
  const ghostRef = useRef<{ ln: number; t: number } | null>(null);
  useEffect(() => {
    if (!isPowered) return;
    const rmssd = metrics.rmssd;
    const hr = metrics.meanHr;
    if (!(rmssd > 0) || !(hr > 0)) return;
    const now = Date.now();
    const ln = Math.log(rmssd);
    const valid = rmssd >= 3 && rmssd <= 250 && hr >= 35 && hr <= 120;
    const arr = samplesRef.current;
    arr.push({ t: now, ln, hr, valid });
    while (arr.length && now - arr[0].t > 10 * 60 * 1000) arr.shift();
    if (valid) {
      const g = ghostRef.current;
      if (!g) ghostRef.current = { ln, t: now };
      else {
        const dt = Math.max(0, (now - g.t) / 1000);
        const alpha = 1 - Math.exp(-dt / GHOST_TAU_S);
        ghostRef.current = { ln: g.ln + alpha * (ln - g.ln), t: now };
      }
    }
  }, [metrics.rmssd, metrics.meanHr, isPowered]);

  // ---------------------------------------------------------------- capture
  const [durationSec, setDurationSec] = useState<number>(180);
  const [capture, setCapture] = useState<{ startTs: number; durationSec: number } | null>(null);
  const [tick, setTick] = useState(0);
  const [log, setLog] = useState<VagalAgeEntry[]>(() => loadVagalLog());
  const [lastResultId, setLastResultId] = useState<string | null>(null);

  const [ghostLn, setGhostLn] = useState<number | null>(null);
  const [readiness, setReadiness] = useState({ ready: false, hrCv: 1, count: 0, validPct: 0, reason: 'Waiting for beats' });

  const finishCapture = useCallback(
    (cap: { startTs: number; durationSec: number }) => {
      const pool = samplesRef.current.filter(s => s.t >= cap.startTs);
      const valid = pool.filter(s => s.valid);
      if (valid.length < 6) {
        setCapture(null);
        return;
      }
      const ln = median(valid.map(s => s.ln));
      const meanHr = valid.reduce((s, v) => s + v.hr, 0) / valid.length;
      const hrCv = cv(valid.map(s => s.hr));
      const validFrac = valid.length / Math.max(1, pool.length);
      const quality = Math.max(0, Math.min(100, 100 * validFrac * (1 - Math.min(1, hrCv / 0.15))));
      const va = vagalAgeFromLn(ln, sex);
      const z = zScoreFor(ln, userAge, sex);
      const ts = Date.now();
      const hour = new Date(ts).getHours();
      const next = appendVagalEntry({
        timestamp: ts,
        durationSec: Math.round((ts - cap.startTs) / 1000),
        lnRmssd: ln,
        rmssd: Math.exp(ln),
        meanHr,
        vagalAge: va.age,
        ageBound: va.bound,
        zScore: z,
        percentile: percentileFromZ(z),
        chronoAge: userAge,
        sex,
        quality,
        morning: hour >= 4 && hour < 11
      });
      setLog(next);
      setLastResultId(next[0]?.id ?? null);
      setCapture(null);
    },
    [sex, userAge]
  );

  // Slow UI tick: ghost marker, readiness, capture progress
  useEffect(() => {
    if (!isPowered || isMinimized) return;
    const handle = window.setInterval(() => {
      const now = Date.now();
      const recent = samplesRef.current.filter(s => now - s.t <= READY_WINDOW_MS);
      const validRecent = recent.filter(s => s.valid);
      const hrCv = cv(validRecent.map(s => s.hr));
      const validPct = recent.length ? (validRecent.length / recent.length) * 100 : 0;
      let reason = 'Ready: sit or lie still and breathe normally';
      let ready = true;
      if (validRecent.length < 8) {
        ready = false;
        reason = 'Waiting for enough clean beats';
      } else if (validPct < 80) {
        ready = false;
        reason = 'Signal noisy: check sensor contact';
      } else if (hrCv > 0.08) {
        ready = false;
        reason = 'Heart rate still settling: stay still a moment';
      }
      setReadiness({ ready, hrCv, count: validRecent.length, validPct, reason });
      const g = ghostRef.current;
      setGhostLn(g && now - g.t < 60000 ? Math.round(g.ln * 50) / 50 : null);
      setTick(t => t + 1);
    }, TICK_MS);
    return () => window.clearInterval(handle);
  }, [isPowered, isMinimized]);

  useEffect(() => {
    if (!capture) return;
    if (Date.now() - capture.startTs >= capture.durationSec * 1000) finishCapture(capture);
  }, [tick, capture, finishCapture]);

  useEffect(() => {
    if (!isPowered && capture) setCapture(null);
  }, [isPowered, capture]);

  const startCapture = () => {
    setLastResultId(null);
    setCapture({ startTs: Date.now(), durationSec });
  };

  const captureProgress = capture ? Math.min(1, (Date.now() - capture.startTs) / (capture.durationSec * 1000)) : 0;
  const captureRemaining = capture ? Math.max(0, Math.ceil(capture.durationSec - (Date.now() - capture.startTs) / 1000)) : 0;

  // ---------------------------------------------------------------- derived
  const latest = log[0] ?? null;
  const settledLn = latest?.lnRmssd ?? 0;
  const settledAge = latest ? vagalAgeFromLn(latest.lnRmssd, sex) : { age: NaN, bound: null as 'below' | 'above' | null };
  const settledZ = latest ? zScoreFor(latest.lnRmssd, userAge, sex) : 0;
  const settledPct = latest ? percentileFromZ(settledZ) : 0;
  const ageDelta = latest && isFinite(settledAge.age) ? Math.round(settledAge.age - userAge) : 0;
  const status = latest ? statusFor(settledZ) : { label: 'No settled reading yet', plain: 'No calm reading yet', short: '--', color: '#94a3b8' };
  const isIntuitive = lens === 'INTUITIVE';
  const statusLabel = isIntuitive ? status.plain : status.label;
  const baseline = useMemo(() => personalBaseline(log), [log]);
  const ghostAge = ghostLn ? vagalAgeFromLn(ghostLn, sex) : null;

  // ---------------------------------------------------------------- chart
  const [view, setView] = useState<ChartView>('NORMS');
  const [hoverX, setHoverX] = useState<number | null>(null);

  const drawRef = useRef<any>(null);
  drawRef.current = { userAge, sex, settledLn, ghostLn, status, isDarkMode, hoverX, view, log, baseline, settledAge, plain: isIntuitive };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const d = drawRef.current;
    const dark: boolean = d.isDarkMode;
    ctx.clearRect(0, 0, width, height);
    const padL = 40;
    const padR = 14;
    const padT = 20;
    const padB = 22;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);
    const mapY = (ln: number) => padT + plotH - ((Math.max(LN_MIN, Math.min(LN_MAX, ln)) - LN_MIN) / (LN_MAX - LN_MIN)) * plotH;
    const textCol = dark ? '#94a3b8' : '#475569';
    const gridCol = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

    // y grid in ms on a log scale
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    MS_TICKS.forEach(ms => {
      const y = mapY(Math.log(ms));
      ctx.strokeStyle = gridCol;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillStyle = textCol;
      ctx.fillText(`${ms}ms`, padL - 4, y + 3);
    });

    if (d.view === 'NORMS') {
      const mapX = (a: number) => padL + ((a - NORM_MIN_AGE) / (NORM_MAX_AGE - NORM_MIN_AGE)) * plotW;
      const band = (pLo: number, pHi: number, fill: string) => {
        ctx.beginPath();
        for (let a = NORM_MIN_AGE; a <= NORM_MAX_AGE; a += 1) {
          const x = mapX(a);
          const y = mapY(lnRmssdAtPercentile(a, pHi, d.sex));
          if (a === NORM_MIN_AGE) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let a = NORM_MAX_AGE; a >= NORM_MIN_AGE; a -= 1) {
          ctx.lineTo(mapX(a), mapY(lnRmssdAtPercentile(a, pLo, d.sex)));
        }
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      band(10, 90, dark ? 'rgba(56,189,248,0.08)' : 'rgba(2,132,199,0.07)');
      band(25, 75, dark ? 'rgba(56,189,248,0.14)' : 'rgba(2,132,199,0.12)');

      ctx.beginPath();
      for (let a = NORM_MIN_AGE; a <= NORM_MAX_AGE; a += 1) {
        const x = mapX(a);
        const y = mapY(expectedLnRmssd(a, d.sex));
        if (a === NORM_MIN_AGE) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = dark ? 'rgba(148,163,184,0.75)' : 'rgba(71,85,105,0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // x labels
      ctx.fillStyle = textCol;
      ctx.textAlign = 'center';
      [20, 30, 40, 50, 60, 70, 80].forEach(a => ctx.fillText(`${a}`, mapX(a), height - 6));
      ctx.textAlign = 'left';
      ctx.fillText(
        d.plain ? 'By age · line = typical person · shading = where most people land' : 'Age cohort · median, 25–75th, 10–90th percentile',
        padL + 4,
        padT - 7
      );

      const age = Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, d.userAge));
      const ux = mapX(age);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.22)';
      ctx.beginPath();
      ctx.moveTo(ux, padT);
      ctx.lineTo(ux, padT + plotH);
      ctx.stroke();
      ctx.restore();

      // Live ghost marker (muted, slow-smoothed)
      if (d.ghostLn) {
        const gy = mapY(d.ghostLn);
        ctx.beginPath();
        ctx.arc(ux, gy, 5, 0, Math.PI * 2);
        ctx.strokeStyle = dark ? 'rgba(203,213,225,0.55)' : 'rgba(71,85,105,0.55)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Settled reading + projection onto the median curve (vagal age)
      if (d.settledLn > 0) {
        const sy = mapY(d.settledLn);
        const va = d.settledAge.age;
        if (isFinite(va)) {
          const vx = mapX(Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, va)));
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = d.status.color;
          ctx.globalAlpha = 0.7;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(ux, sy);
          ctx.lineTo(vx, sy);
          ctx.stroke();
          ctx.restore();
          ctx.beginPath();
          ctx.arc(vx, sy, 3, 0, Math.PI * 2);
          ctx.fillStyle = d.status.color;
          ctx.fill();
          ctx.fillStyle = d.status.color;
          ctx.textAlign = vx > width - 60 ? 'right' : 'left';
          ctx.fillText(`≈${formatAge(va, d.settledAge.bound)}y`, vx + (vx > width - 60 ? -6 : 6), sy - 6);
        }
        ctx.beginPath();
        ctx.arc(ux, sy, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = d.status.color;
        ctx.fill();
        ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Hover readout
      if (d.hoverX !== null) {
        const hx = padL + d.hoverX * plotW;
        if (hx >= padL && hx <= padL + plotW) {
          const ha = NORM_MIN_AGE + d.hoverX * (NORM_MAX_AGE - NORM_MIN_AGE);
          ctx.strokeStyle = dark ? 'rgba(148,163,184,0.35)' : 'rgba(71,85,105,0.35)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, padT);
          ctx.lineTo(hx, padT + plotH);
          ctx.stroke();
          const med = Math.exp(expectedLnRmssd(ha, d.sex));
          const p25 = Math.exp(lnRmssdAtPercentile(ha, 25, d.sex));
          const p75 = Math.exp(lnRmssdAtPercentile(ha, 75, d.sex));
          const label = d.plain
            ? `Age ${Math.round(ha)}: typical ${med.toFixed(0)} ms (most ${p25.toFixed(0)}–${p75.toFixed(0)})`
            : `${Math.round(ha)}y: median ${med.toFixed(0)}ms (IQR ${p25.toFixed(0)}–${p75.toFixed(0)})`;
          ctx.font = '10px monospace';
          const tw = ctx.measureText(label).width + 10;
          const bx = Math.min(width - padR - tw, Math.max(padL, hx + 6));
          ctx.fillStyle = dark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
          ctx.fillRect(bx, padT + 2, tw, 16);
          ctx.fillStyle = textCol;
          ctx.textAlign = 'left';
          ctx.fillText(label, bx + 5, padT + 13);
        }
      }
      return;
    }

    // ---------------- TREND view
    const entries: VagalAgeEntry[] = [...d.log].reverse(); // oldest → newest
    ctx.textAlign = 'left';
    ctx.fillStyle = textCol;
    if (entries.length === 0) {
      ctx.textAlign = 'center';
      ctx.fillText(d.plain ? 'No calm readings yet. Take one to start your trend.' : 'No settled readings yet. Take one to start your trend.', padL + plotW / 2, padT + plotH / 2);
      return;
    }
    const tMax = Math.max(Date.now(), entries[entries.length - 1].timestamp);
    const tMin = Math.min(entries[0].timestamp, tMax - 7 * 86400000);
    const mapT = (t: number) => padL + ((t - tMin) / Math.max(1, tMax - tMin)) * plotW;

    ctx.fillText(
      d.plain ? 'Your calm readings · shading = your usual range · line = weekly average' : 'Settled readings · personal baseline ±1 SD · 7-day mean',
      padL + 4,
      padT - 7
    );

    if (d.baseline) {
      const yTop = mapY(d.baseline.mean + d.baseline.sd);
      const yBot = mapY(d.baseline.mean - d.baseline.sd);
      ctx.fillStyle = dark ? 'rgba(45,212,191,0.10)' : 'rgba(13,148,136,0.10)';
      ctx.fillRect(padL, yTop, plotW, Math.max(1, yBot - yTop));
    }

    // Cohort median for chronological age
    const cy = mapY(expectedLnRmssd(d.userAge, d.sex));
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.55)' : 'rgba(71,85,105,0.55)';
    ctx.beginPath();
    ctx.moveTo(padL, cy);
    ctx.lineTo(padL + plotW, cy);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = textCol;
    ctx.textAlign = 'right';
    ctx.fillText(d.plain ? `typical at ${d.userAge}` : `age-${d.userAge} median`, padL + plotW, cy - 4);

    // 7-day rolling mean
    ctx.beginPath();
    entries.forEach((e, i) => {
      const win = entries.filter(o => o.timestamp <= e.timestamp && o.timestamp > e.timestamp - 7 * 86400000);
      const m = win.reduce((s, o) => s + o.lnRmssd, 0) / win.length;
      const x = mapT(e.timestamp);
      const y = mapY(m);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    entries.forEach(e => {
      const x = mapT(e.timestamp);
      const y = mapY(e.lnRmssd);
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      const col = statusFor(zScoreFor(e.lnRmssd, d.userAge, d.sex)).color;
      if (e.morning) {
        ctx.fillStyle = col;
        ctx.fill();
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    });

    // x labels (dates)
    ctx.fillStyle = textCol;
    ctx.textAlign = 'center';
    for (let i = 0; i <= 3; i++) {
      const t = tMin + ((tMax - tMin) * i) / 3;
      const dt = new Date(t);
      ctx.fillText(`${dt.getMonth() + 1}/${dt.getDate()}`, padL + (plotW * i) / 3, height - 6);
    }

    if (d.hoverX !== null) {
      const tHover = tMin + d.hoverX * (tMax - tMin);
      let best: VagalAgeEntry | null = null;
      entries.forEach(e => {
        if (!best || Math.abs(e.timestamp - tHover) < Math.abs(best.timestamp - tHover)) best = e;
      });
      if (best) {
        const b: VagalAgeEntry = best;
        const x = mapT(b.timestamp);
        const y = mapY(b.lnRmssd);
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.strokeStyle = dark ? '#e2e8f0' : '#0f172a';
        ctx.lineWidth = 1;
        ctx.stroke();
        const dt = new Date(b.timestamp);
        const va = vagalAgeFromLn(b.lnRmssd, d.sex);
        const label = `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')} · ${b.rmssd.toFixed(0)}ms · ≈${formatAge(va.age, va.bound)}y`;
        ctx.font = '10px monospace';
        const tw = ctx.measureText(label).width + 10;
        const bx = Math.min(width - padR - tw, Math.max(padL, x + 8));
        ctx.fillStyle = dark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
        ctx.fillRect(bx, padT + 2, tw, 16);
        ctx.fillStyle = textCol;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 5, padT + 13);
      }
    }
  };

  const redrawKey = [
    view,
    isIntuitive,
    userAge,
    sex,
    settledLn.toFixed(3),
    ghostLn ?? 'x',
    isDarkMode,
    hoverX ?? 'h',
    log.length,
    log[0]?.id ?? '',
    status.color
  ].join('|');

  const onChartMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const plotW = rect.width - 40 - 14;
    if (plotW <= 0) return;
    const f = (e.clientX - rect.left - 40) / plotW;
    if (f < 0 || f > 1) {
      setHoverX(null);
      return;
    }
    setHoverX(Math.round(f * 200) / 200);
  };

  // ---------------------------------------------------------------- log ui
  const [logOpen, setLogOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!confirmClear) return;
    const h = window.setTimeout(() => setConfirmClear(false), 5000);
    return () => window.clearTimeout(h);
  }, [confirmClear]);

  const exportCsv = () => {
    try {
      const blob = new Blob([vagalLogToCsv(log)], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vagal-age-log-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      /* ignore */
    }
  };

  // ---------------------------------------------------------------- lens copy
  const [selectedMetric, setSelectedMetric] = useState<InspectorKey>(null);
  const ageStr = latest ? formatAge(settledAge.age, settledAge.bound) : '--';

  const coachingCue = (() => {
    if (capture) {
      return lens === 'INTUITIVE'
        ? `Stay still and breathe normally. About ${captureRemaining}s left.`
        : `Capturing settled window: ${captureRemaining}s remaining, ${readiness.count} clean samples in the last 30s.`;
    }
    if (!latest) {
      return lens === 'INTUITIVE'
        ? 'Sit or lie still for a minute, then press Start to take a calm 3-minute reading.'
        : 'No settled reading on file. Run a 2–5 min rested capture; single-beat values are not age-comparable.';
    }
    if (lens === 'INTUITIVE') {
      return ageDelta <= 0
        ? `Your nervous system reads like a ${ageStr}-year-old's, about ${Math.abs(ageDelta)} years younger than you. Morning readings are the fairest comparison.`
        : `Your nervous system reads like a ${ageStr}-year-old's today. Sleep, stress and caffeine shift this a lot; look at the weekly trend, not one reading.`;
    }
    if (lens === 'FRONTIER') {
      return `Vagal age ${ageStr}y vs ${userAge}y chronological. Repeated resonance breathing and recovery can move the personal baseline over weeks; track the 7-day mean.`;
    }
    return `ln(RMSSD) ${settledLn.toFixed(2)} vs age-${userAge} median ${expectedLnRmssd(userAge, sex).toFixed(2)} · Z ${settledZ >= 0 ? '+' : ''}${settledZ.toFixed(2)} · P${Math.round(settledPct)}.`;
  })();

  const subtitle =
    lens === 'INTUITIVE'
      ? `How young your resting nervous system reads · ${statusLabel}`
      : `Age & sex norm model · ${status.label}`;

  const inspectorText: Record<Exclude<InspectorKey, null>, string> = {
    AGE: latest
      ? lens === 'INTUITIVE'
        ? `Your last settled reading matches a typical ${ageStr}-year-old. ${ageDelta <= 0 ? `That is ${Math.abs(ageDelta)} years younger than your age.` : `That is ${ageDelta} years older than your age; a poor night or a stressful day can do this.`}`
        : `Vagal age = the age at which the cohort median ln(RMSSD) equals your settled ln(RMSSD) (${settledLn.toFixed(2)}). Δ vs chronological: ${ageDelta > 0 ? '+' : ''}${ageDelta}y. Reading quality ${Math.round(latest.quality)}/100, ${latest.durationSec}s window.`
      : isIntuitive
        ? 'Take a calm reading to see your nervous-system age.'
        : 'Take a settled reading to estimate vagal age.',
    ZSCORE: latest
      ? isIntuitive
        ? `You score higher than about ${Math.round(settledPct)} out of 100 people your age${sex === 'pooled' ? '' : ` and sex`}. Most healthy adults land somewhere in the middle.`
        : `Z ${settledZ >= 0 ? '+' : ''}${settledZ.toFixed(2)}σ (percentile ${Math.round(settledPct)}) relative to the age-${userAge} ${sex === 'pooled' ? 'pooled' : sex} median, σ(ln RMSSD) = 0.50. Roughly 68% of healthy adults fall within ±1σ.`
      : isIntuitive
        ? 'Take a calm reading to see how you compare with people your age.'
        : 'Take a settled reading to compute your cohort Z-score.',
    LN_RMSSD: latest
      ? isIntuitive
        ? `Your calm reading was ${latest.rmssd.toFixed(0)} ms. Higher means your body is recovering and relaxing well. ${baseline ? `Your usual is about ${Math.exp(baseline.mean).toFixed(0)} ms.` : 'After three readings you will see your usual level.'}`
        : `Settled RMSSD ${latest.rmssd.toFixed(1)} ms (ln ${settledLn.toFixed(2)}), the median of rolling RMSSD across the capture. Live smoothed value: ${ghostLn ? `${Math.exp(ghostLn).toFixed(0)} ms` : '--'}. ${baseline ? `Your ${baseline.morningOnly ? 'morning ' : ''}baseline: ${Math.exp(baseline.mean).toFixed(0)} ms (n=${baseline.count}).` : 'Three or more readings build your personal baseline.'}`
      : isIntuitive
        ? 'This shows how much your heartbeat naturally varies when you are calm. More variation usually means better recovery.'
        : 'Log-transforming RMSSD makes day-to-day changes comparable across people and ages.'
  };

  const btn = isDarkMode
    ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
    : 'bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900';
  const segOn = isDarkMode ? 'bg-slate-800 text-cyan-300' : 'bg-white text-slate-900 shadow-sm';
  const segOff = isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Nervous System Age', empirical: 'Autonomic Bio-Age & Norms' }}
      subtitle={subtitle}
      icon={<Sparkles className="w-4 h-4 text-cyan-400" />}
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
      headerContent={<HeaderStatusReadout label={isIntuitive ? 'Body age' : 'Bio-Age'} value={ageStr} unit={isIntuitive ? 'years' : 'yr'} accentColor={status.color} />}
      coachingPrefix={statusLabel}
      coachingAccentColor={status.color}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        {/* Profile row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-400">Your age</span>
            <button type="button" onClick={() => updateAge(userAge - 1)} className={`p-1.5 rounded border transition-colors ${btn}`} aria-label="Decrease age">
              <Minus size={12} />
            </button>
            <input
              type="number"
              inputMode="numeric"
              min={NORM_MIN_AGE}
              max={NORM_MAX_AGE}
              value={ageDraft}
              onChange={e => setAgeDraft(e.target.value)}
              onBlur={() => {
                const n = parseInt(ageDraft, 10);
                if (isFinite(n)) updateAge(n);
                else setAgeDraft(String(userAge));
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className={`w-14 text-center text-sm font-mono tabular-nums rounded border py-0.5 ${
                isDarkMode ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
              }`}
              aria-label={isIntuitive ? 'Your age' : 'Chronological age'}
            />
            <button type="button" onClick={() => updateAge(userAge + 1)} className={`p-1.5 rounded border transition-colors ${btn}`} aria-label="Increase age">
              <Plus size={12} />
            </button>
          </div>
          <div className={`inline-flex p-0.5 rounded-lg border ${isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'}`} role="radiogroup" aria-label={isIntuitive ? 'Compare with' : 'Reference sex'}>
            {(['female', 'male', 'pooled'] as VagalSex[]).map(s => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={sex === s}
                onClick={() => updateSex(s)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${sex === s ? segOn : segOff}`}
              >
                {s === 'female' ? (isIntuitive ? 'Women' : 'Female') : s === 'male' ? (isIntuitive ? 'Men' : 'Male') : isIntuitive ? 'Everyone' : 'Pooled'}
              </button>
            ))}
          </div>
        </div>

        {/* Settled capture panel */}
        <div className={`rounded-xl border px-3 py-2.5 ${isDarkMode ? 'bg-slate-900/40 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="inline-block w-2 h-2 rounded-full shrink-0 transition-colors duration-700"
                style={{ backgroundColor: capture ? '#38bdf8' : readiness.ready ? '#2dd4bf' : '#94a3b8' }}
                aria-hidden
              />
              <span className="text-xs text-slate-400 truncate">
                {capture
                  ? `${isIntuitive ? 'Calm reading in progress' : 'Settled reading in progress'} · ${Math.floor(captureRemaining / 60)}:${String(captureRemaining % 60).padStart(2, '0')} left`
                  : readiness.reason}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {!capture && (
                <div className={`inline-flex p-0.5 rounded-lg border ${isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200'}`} role="radiogroup" aria-label={isIntuitive ? 'How long' : 'Capture length'}>
                  {DURATIONS.map(dur => (
                    <button
                      key={dur}
                      type="button"
                      role="radio"
                      aria-checked={durationSec === dur}
                      onClick={() => setDurationSec(dur)}
                      className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors ${durationSec === dur ? segOn : segOff}`}
                    >
                      {dur / 60}{isIntuitive ? ' min' : 'm'}
                    </button>
                  ))}
                </div>
              )}
              {capture ? (
                <button type="button" onClick={() => setCapture(null)} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs ${btn}`}>
                  <Square size={11} /> Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startCapture}
                  disabled={!isPowered || readiness.count < 4}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs disabled:opacity-40 ${
                    isDarkMode ? 'bg-cyan-950/50 border-cyan-700/60 text-cyan-200 hover:bg-cyan-900/50' : 'bg-cyan-50 border-cyan-300 text-cyan-800'
                  }`}
                  title={
                    readiness.ready
                      ? isIntuitive ? 'Start a calm reading' : 'Start settled reading'
                      : isIntuitive ? 'You can start now, but waiting until you are settled gives a better reading' : 'You can start now; readiness improves accuracy'
                  }
                >
                  <Play size={11} /> Start
                </button>
              )}
            </div>
          </div>
          {capture && (
            <div className={`mt-2 h-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div className="h-full bg-cyan-500/70 transition-[width] duration-[2000ms] ease-linear" style={{ width: `${captureProgress * 100}%` }} />
            </div>
          )}
          {!capture && lastResultId && latest?.id === lastResultId && (
            <div className="mt-2 text-[11px] text-slate-400">
              {isIntuitive
                ? `Saved. Your nervous system reads about ${ageStr} years old this time (reading quality ${Math.round(latest.quality)} out of 100).`
                : `Saved: ${latest.rmssd.toFixed(0)} ms, vagal age ≈${ageStr}y, quality ${Math.round(latest.quality)}/100.`}
              {latest.quality < 50 ? (isIntuitive ? ' The signal was shaky; try again while sitting still.' : ' Low quality; consider retaking while still.') : ''}
            </div>
          )}
        </div>

        {/* Chart */}
        <div className="flex items-center justify-between gap-2">
          <div className={`inline-flex p-0.5 rounded-lg border ${isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'}`} role="tablist" aria-label={isIntuitive ? 'Chart' : 'Chart view'}>
            {(['NORMS', 'TREND'] as ChartView[]).map(v => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${view === v ? segOn : segOff}`}
              >
                {v === 'NORMS' ? (isIntuitive ? 'Vs my age group' : 'Age norms') : 'My trend'}
              </button>
            ))}
          </div>
          <span className="text-[10px] font-mono text-slate-500 truncate">
            {view === 'NORMS' ? (isIntuitive ? '● saved reading  ○ right now' : '● settled  ○ live (smoothed)') : '● morning  ○ other'}
          </span>
        </div>
        <div
          className={`w-full h-52 rounded-xl border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}
          onMouseMove={onChartMove}
          onMouseLeave={() => setHoverX(null)}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={redrawKey}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={
              isIntuitive
                ? view === 'NORMS' ? 'How you compare with people your age' : 'Your calm readings over time'
                : view === 'NORMS' ? 'Age and sex RMSSD norm percentile chart' : 'Personal settled vagal readings trend chart'
            }
          />
        </div>

        {/* Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={lens === 'INTUITIVE' ? 'Nervous-system age' : 'Vagal Age'}
            value={ageStr}
            unit={isIntuitive ? 'years' : 'yrs'}
            sublabel={
              latest
                ? isIntuitive
                  ? `${ageDelta <= 0 ? `${Math.abs(ageDelta)} younger` : `${ageDelta} older`} than you · ${formatAgo(latest.timestamp)}`
                  : `${ageDelta > 0 ? '+' : ''}${ageDelta}y vs ${userAge} · ${formatAgo(latest.timestamp)}`
                : isIntuitive
                  ? 'Take a calm reading'
                  : 'Take a settled reading'
            }
            accentColor={status.color}
            isDarkMode={isDarkMode}
            onClick={() => setSelectedMetric(p => (p === 'AGE' ? null : 'AGE'))}
          />
          <MetricReadout
            label={lens === 'INTUITIVE' ? 'Vs people your age' : 'Percentile'}
            value={latest ? Math.round(settledPct) : '--'}
            unit={lens === 'INTUITIVE' ? 'of 100' : 'P'}
            sublabel={latest ? (isIntuitive ? 'higher is better' : `Z ${settledZ >= 0 ? '+' : ''}${settledZ.toFixed(2)}σ`) : '--'}
            accentColor={status.color}
            isDarkMode={isDarkMode}
            onClick={() => setSelectedMetric(p => (p === 'ZSCORE' ? null : 'ZSCORE'))}
          />
          <MetricReadout
            label={lens === 'INTUITIVE' ? 'Recovery score' : 'Settled RMSSD'}
            value={latest ? latest.rmssd.toFixed(0) : '--'}
            unit="ms"
            sublabel={latest ? (isIntuitive ? 'higher = better recovery' : `ln ${settledLn.toFixed(2)}`) : '--'}
            isDarkMode={isDarkMode}
            onClick={() => setSelectedMetric(p => (p === 'LN_RMSSD' ? null : 'LN_RMSSD'))}
          />
          <MetricReadout
            label={isIntuitive ? 'Right now' : 'Live (smoothed)'}
            value={ghostLn ? Math.exp(ghostLn).toFixed(0) : '--'}
            unit="ms"
            sublabel={
              ghostAge && isFinite(ghostAge.age)
                ? isIntuitive
                  ? `about ${formatAge(ghostAge.age, ghostAge.bound)} years, not saved`
                  : `≈${formatAge(ghostAge.age, ghostAge.bound)}y, not saved`
                : isIntuitive
                  ? 'Waiting for heartbeats'
                  : 'Awaiting beats'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {selectedMetric && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
              isDarkMode ? 'bg-slate-900/90 border-cyan-500/40 text-slate-200' : 'bg-cyan-50 border-cyan-200 text-slate-800'
            }`}
          >
            {inspectorText[selectedMetric]}
          </div>
        )}

        {/* Bonnemeier, Koskinen & Acharya Stratified Linear + Nonlinear Norms */}
        {(() => {
          const norms = getStratifiedAutonomicNorms(userAge, sex);
          const liveSdnn = sdnn ?? metrics.sdnn ?? 0;
          const liveRmssd = metrics.rmssd ?? 0;
          const sdnnLo = norms.expectedSdnnMs * 0.6;
          const sdnnHi = norms.expectedSdnnMs * 1.5;
          const rmssdLo = norms.expectedRmssdMs * 0.55;
          const rmssdHi = norms.expectedRmssdMs * 1.65;
          const a1Lo = Math.max(0.75, norms.expectedAlpha1 - 0.18);
          const a1Hi = Math.min(1.4, norms.expectedAlpha1 + 0.18);
          const seLo = Math.max(0.8, norms.expectedSampEn - 0.35);
          const seHi = norms.expectedSampEn + 0.35;
          const rows = [
            {
              name: 'SDNN',
              live: liveSdnn > 0 ? `${liveSdnn.toFixed(0)} ms` : '--',
              norm: `${norms.expectedSdnnMs.toFixed(0)} ms (${sdnnLo.toFixed(0)}–${sdnnHi.toFixed(0)})`,
              inRange: liveSdnn >= sdnnLo && liveSdnn <= sdnnHi
            },
            {
              name: 'RMSSD',
              live: liveRmssd > 0 ? `${liveRmssd.toFixed(0)} ms` : '--',
              norm: `${norms.expectedRmssdMs.toFixed(0)} ms (${rmssdLo.toFixed(0)}–${rmssdHi.toFixed(0)})`,
              inRange: liveRmssd >= rmssdLo && liveRmssd <= rmssdHi
            },
            {
              name: 'DFA α1',
              live: alpha1 && alpha1 > 0 ? alpha1.toFixed(2) : '--',
              norm: `${norms.expectedAlpha1.toFixed(2)} (${a1Lo.toFixed(2)}–${a1Hi.toFixed(2)})`,
              inRange: Boolean(alpha1 && alpha1 >= a1Lo && alpha1 <= a1Hi)
            },
            {
              name: 'SampEn',
              live: sampEn && sampEn > 0 ? sampEn.toFixed(2) : '--',
              norm: `${norms.expectedSampEn.toFixed(2)} (${seLo.toFixed(2)}–${seHi.toFixed(2)})`,
              inRange: Boolean(sampEn && sampEn >= seLo && sampEn <= seHi)
            }
          ];
          return (
            <div className={`rounded-xl border px-3 py-2.5 flex flex-col gap-2 ${isDarkMode ? 'bg-slate-900/40 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-300">
                  {isIntuitive ? 'Linear & Complexity Benchmarks' : `${norms.cohort} Stratified Norms`}
                </span>
                <span className="font-mono text-slate-500">
                  Age {userAge} · {sex}
                </span>
              </div>
              <div className="text-[10px] text-slate-400">{norms.sexSlopeNote}</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                {rows.map(r => (
                  <div
                    key={r.name}
                    className={`rounded-lg border px-2.5 py-1.5 ${
                      isDarkMode ? 'bg-slate-950/70 border-slate-800/90' : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>{r.name}</span>
                      <span className={r.inRange ? 'text-teal-400' : 'text-slate-500'}>{r.live}</span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 truncate" title={r.norm}>
                      Norm {r.norm}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Session log */}
        <div className={`rounded-xl border ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
          <button
            type="button"
            onClick={() => setLogOpen(o => !o)}
            className="w-full flex items-center justify-between px-3 py-2 text-xs text-slate-400"
            aria-expanded={logOpen}
          >
            <span>
              {isIntuitive ? 'Your readings' : 'Reading log'} · {log.length} {isIntuitive ? (log.length === 1 ? 'reading' : 'readings') : log.length === 1 ? 'entry' : 'entries'}
              {baseline ? (isIntuitive ? ` · usual ${Math.exp(baseline.mean).toFixed(0)} ms` : ` · baseline ${Math.exp(baseline.mean).toFixed(0)} ms`) : ''}
            </span>
            {logOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {logOpen && (
            <div className="px-3 pb-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={exportCsv} disabled={!log.length} className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] disabled:opacity-40 ${btn}`}>
                  <Download size={11} /> {isIntuitive ? 'Save as spreadsheet' : 'CSV'}
                </button>
                {confirmClear ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setLog(clearVagalLog());
                        setConfirmClear(false);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] border-rose-500/60 text-rose-300 bg-rose-950/40"
                    >
                      <Trash2 size={11} /> {isIntuitive ? 'Yes, delete all' : 'Confirm clear all'}
                    </button>
                    <button type="button" onClick={() => setConfirmClear(false)} className={`px-2 py-1 rounded border text-[11px] ${btn}`}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmClear(true)} disabled={!log.length} className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] disabled:opacity-40 ${btn}`}>
                    <Trash2 size={11} /> {isIntuitive ? 'Delete all…' : 'Clear…'}
                  </button>
                )}
              </div>
              <div className="max-h-56 overflow-y-auto flex flex-col divide-y divide-slate-800/60">
                {log.length === 0 && <div className="text-[11px] text-slate-500 py-2">{isIntuitive ? 'Nothing saved yet.' : 'No readings yet.'}</div>}
                {log.map(e => {
                  const dt = new Date(e.timestamp);
                  const va = vagalAgeFromLn(e.lnRmssd, sex);
                  const col = statusFor(zScoreFor(e.lnRmssd, userAge, sex)).color;
                  return (
                    <div key={e.id} className="flex items-center justify-between gap-2 py-1.5 text-[11px] font-mono tabular-nums">
                      <span className="text-slate-500 shrink-0">
                        {dt.getMonth() + 1}/{dt.getDate()} {String(dt.getHours()).padStart(2, '0')}:{String(dt.getMinutes()).padStart(2, '0')}
                        {e.morning ? ' ☀' : ''}
                      </span>
                      <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>{e.rmssd.toFixed(0)}ms</span>
                      <span style={{ color: col }}>≈{formatAge(va.age, va.bound)}y</span>
                      <span className="text-slate-500 hidden sm:inline">{Math.round(e.meanHr)}bpm</span>
                      <span className="text-slate-500 hidden sm:inline">{isIntuitive ? `quality ${Math.round(e.quality)}` : `Q${Math.round(e.quality)}`}</span>
                      <button
                        type="button"
                        onClick={() => setLog(deleteVagalEntry(e.id))}
                        className="p-1 rounded text-slate-500 hover:text-rose-400"
                        aria-label="Delete reading"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <DualLensPanel
          classicalTitle="Age- and Sex-Normalized Parasympathetic Decline"
          classicalBody="Short-term RMSSD falls steeply from the 20s to the 50s, then plateaus. ln(RMSSD) is close to normally distributed within an age band, so a reading can be expressed as a Z-score and percentile. Vagal age is the age whose cohort median matches your settled ln(RMSSD). Use rested 2–5 min readings, ideally each morning; single-beat values are not comparable."
          classicalFormula="Z = [ ln(RMSSD) − μ(age, sex) ] / 0.50   ·   VagalAge = μ⁻¹( ln RMSSD )"
          frontierTitle="Adaptive Biological Time"
          frontierBody="Chronological age advances linearly, while vagal elasticity responds to training, sleep, and resonance breathing. The personal 7-day mean against your own baseline band is the signal; a single day is mostly noise."
          frontierCitation="Reference curve: composite of Nunan 2010, Voss 2015 (PLoS One), Umetani 1998 (JACC). Educational, not diagnostic."
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
