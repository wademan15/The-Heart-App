import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Circle, Square, FileText, X, Download, Volume2, VolumeX, Save, Check } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { moduleAudioEngine, ModuleAudioState } from '../../services/moduleAudioEngine';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import {
  cleanBeats,
  computeCoherence,
  computePrsa,
  computeRmssd,
  computeRsa,
  PRSA_HALF_WINDOW,
  PRSA_MIN_ANCHORS,
  RSA_MIN_CYCLES_FOR_SLOPE
} from './vagalDynamicsAnalytics';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import type { BerntsonAutonomicMetrics } from '../../types';

interface VagalDynamicsModuleProps {
  id: string;
  index: number;
  /** Beat-to-beat RR intervals (ms). */
  rrHistory: number[];
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  /** Optional explicit beat-to-beat RR intervals (ms); preferred over rrHistory when provided. */
  rrIntervals?: number[];
  resonantFreq?: number;
  rmssd: number;
  brake: { dc: number; ac?: number };
  prsaCurve?: number[];
  /** Engine "vagal index" = RMSSD / mean RR × 100 (%). */
  vagalEfficiency: number;
  /** Optional engine coherence / syntropy scores (0–100) used when saving to Coherence Memory. */
  coherenceScore?: number;
  syntropyIndex?: number;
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

interface BlockReport {
  durationSec: number;
  approxBeats: number;
  meanRmssd: number;
  peakRmssd: number;
  meanDc: number;
  meanAc: number;
  meanRsaMs: number;
  meanBreathRate: number;
  meanCoherence: number;
  meanVagalIndex: number;
  meanHr: number;
  samples: number;
  timestamp: string;
}

interface LiveSample {
  rmssd: number;
  dc: number;
  ac: number;
  rsaMs: number;
  breathRate: number;
  coherence: number;
  vagalIndex: number;
  hr: number;
}

type ViewTab = 'RSA_WAVE' | 'PRSA_CURVE';

// Calm, low-saturation band palette. Status only changes with hysteresis so it never flickers.
const BANDS = [
  { min: -Infinity, color: '#e07a8a' },
  { min: 2.5, color: '#d9b26a' },
  { min: 4.5, color: '#6fb7d6' },
  { min: 7.5, color: '#5ec4b4' }
];
const BAND_LABELS: Record<ScienceLens, string[]> = {
  INTUITIVE: ['Brake is light right now', 'Brake is warming up', 'Brake is engaged', 'Strong, steady brake'],
  CLASSICAL: ['DC < 2.5 ms (high-risk band)', 'DC 2.5–4.5 ms (intermediate)', 'DC ≥ 4.5 ms (low-risk band)', 'DC ≥ 7.5 ms (robust)'],
  FRONTIER: ['Damping gate open', 'Gate partially closing', 'Ventral vagal gate engaged', 'Gate locked · clean phase transfer']
};
const HYSTERESIS_MS = 0.3;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export const VagalDynamicsModule: React.FC<VagalDynamicsModuleProps> = ({
  id,
  index,
  rrHistory,
  bivariateAutonomic,
  rrIntervals,
  resonantFreq = 6.0,
  rmssd,
  brake,
  prsaCurve = [],
  vagalEfficiency,
  coherenceScore,
  syntropyIndex,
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
  const lens: ScienceLens = globalLens || 'CLASSICAL';

  const [activeTab, setActiveTab] = useState<ViewTab>('RSA_WAVE');
  const [isRecording, setIsRecording] = useState(false);
  const [report, setReport] = useState<BlockReport | null>(null);
  const [prevReport, setPrevReport] = useState<BlockReport | null>(null);
  const [savedToMemory, setSavedToMemory] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // ---- Audio (universal module drone; arbiter-registered, OFF by default) ----
  const [audioState, setAudioState] = useState<ModuleAudioState>(() => moduleAudioEngine.getState());
  useEffect(() => moduleAudioEngine.subscribe(setAudioState), []);
  const isSoundOn = audioState.activeModuleId === id && !audioState.isNativeOverride;

  // ---- Analytics on true beat-to-beat RR ----
  const sourceRr = rrIntervals && rrIntervals.length ? rrIntervals : rrHistory;
  const beats = useMemo(() => cleanBeats(sourceRr || [], 300), [sourceRr]);
  const prsa = useMemo(() => computePrsa(beats), [beats]);
  const rsa = useMemo(() => computeRsa(beats), [beats]);
  const coherence = useMemo(() => computeCoherence(beats), [beats]);
  const localRmssd = useMemo(() => computeRmssd(beats.slice(-60)), [beats]);

  const liveRmssd = rmssd > 0 ? rmssd : localRmssd;
  const dc = prsa ? prsa.dc : brake?.dc || 0;
  const ac = prsa ? prsa.ac : -(brake?.ac ?? 0);
  const anchors = prsa?.dcAnchors ?? 0;
  const prsaCalibrating = !prsa || anchors < PRSA_MIN_ANCHORS;
  const hrNow = beats.length ? 60000 / avg(beats.slice(-5)) : 0;
  const liveCoherence = coherenceScore ?? coherence?.coherencePct ?? 0;

  // ---- Status band with hysteresis (no flicker) ----
  const [bandIdx, setBandIdx] = useState(0);
  useEffect(() => {
    setBandIdx(cur => {
      let next = cur;
      while (next < BANDS.length - 1 && dc >= BANDS[next + 1].min + HYSTERESIS_MS) next++;
      while (next > 0 && dc < BANDS[next].min - HYSTERESIS_MS) next--;
      return next;
    });
  }, [dc]);
  const statusColor = prsaCalibrating ? '#8b95a7' : BANDS[bandIdx].color;
  const statusLabel = prsaCalibrating
    ? lens === 'INTUITIVE'
      ? 'Still learning your brake…'
      : `Calibrating PRSA (${anchors}/${PRSA_MIN_ANCHORS} anchors)`
    : BAND_LABELS[lens][bandIdx];

  // ---- Recorder: 1 s interval sampling in an effect (no render-phase side effects) ----
  const liveRef = useRef<LiveSample>({ rmssd: 0, dc: 0, ac: 0, rsaMs: 0, breathRate: 0, coherence: 0, vagalIndex: 0, hr: 0 });
  liveRef.current = {
    rmssd: liveRmssd,
    dc,
    ac,
    rsaMs: rsa.amplitudeMs,
    breathRate: rsa.breathRateBpm,
    coherence: liveCoherence,
    vagalIndex: vagalEfficiency,
    hr: hrNow
  };
  const recBufRef = useRef<LiveSample[]>([]);
  const recStartRef = useRef(0);

  useEffect(() => {
    if (!isRecording) return;
    const t = window.setInterval(() => {
      recBufRef.current.push({ ...liveRef.current });
      setElapsedSec(Math.round((Date.now() - recStartRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(t);
  }, [isRecording]);

  const toggleRecording = () => {
    if (!isRecording) {
      recBufRef.current = [{ ...liveRef.current }];
      recStartRef.current = Date.now();
      setElapsedSec(0);
      setSavedToMemory(false);
      if (report) setPrevReport(report);
      setReport(null);
      setIsRecording(true);
      return;
    }
    const buf = recBufRef.current.filter(s => s.hr > 0);
    const durationSec = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));
    const meanHr = avg(buf.map(s => s.hr));
    setReport({
      durationSec,
      approxBeats: Math.round((durationSec * meanHr) / 60),
      meanRmssd: avg(buf.map(s => s.rmssd)),
      peakRmssd: buf.reduce((m, s) => Math.max(m, s.rmssd), 0),
      meanDc: avg(buf.map(s => s.dc)),
      meanAc: avg(buf.map(s => s.ac)),
      meanRsaMs: avg(buf.map(s => s.rsaMs)),
      meanBreathRate: avg(buf.map(s => s.breathRate).filter(v => v > 0)),
      meanCoherence: avg(buf.map(s => s.coherence)),
      meanVagalIndex: avg(buf.map(s => s.vagalIndex)),
      meanHr,
      samples: buf.length,
      timestamp: new Date().toISOString()
    });
    setIsRecording(false);
  };

  const download = (content: string, type: string, ext: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vagal_dynamics_block_${Date.now()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const exportJson = () => report && download(JSON.stringify({ block: report, previous: prevReport }, null, 2), 'application/json', 'json');
  const exportCsv = () => {
    if (!report) return;
    const keys = Object.keys(report) as (keyof BlockReport)[];
    const rows = [report, prevReport].filter(Boolean) as BlockReport[];
    const csv = [keys.join(','), ...rows.map(r => keys.map(k => (typeof r[k] === 'number' ? (r[k] as number).toFixed(2) : r[k])).join(','))].join('\n');
    download(csv, 'text/csv', 'csv');
  };
  const saveToMemory = () => {
    if (!report || savedToMemory) return;
    appendCoherenceSession({
      bpm: Math.round(report.meanHr),
      rmssd: Math.round(report.meanRmssd),
      coherenceScore: Math.round(report.meanCoherence),
      syntropyIndex: Math.round(syntropyIndex ?? report.meanCoherence),
      breathCadenceBpm: report.meanBreathRate > 0 ? Math.round(report.meanBreathRate * 10) / 10 : resonantFreq,
      captureMode: 'settled',
      note: `Vagal Brake block · ${report.durationSec}s · DC ${report.meanDc.toFixed(1)} / AC ${report.meanAc.toFixed(1)} ms · RSA ${report.meanRsaMs.toFixed(0)} ms`
    });
    setSavedToMemory(true);
  };

  // ---- Canvas drawing ----
  const drawRef = useRef({ activeTab, beats, rsa, prsa, prsaCurve, statusColor, isDarkMode, prsaCalibrating, anchors, lens });
  drawRef.current = { activeTab, beats, rsa, prsa, prsaCurve, statusColor, isDarkMode, prsaCalibrating, anchors, lens };

  const fluidRef = useRef({
    dc: new SpectrumFluid({ omega: 4.8 }),
    ac: new SpectrumFluid({ omega: 4.8 }),
    prsaMin: NaN,
    prsaMax: NaN,
    rsaMin: NaN,
    rsaMax: NaN,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    grid: new Float32Array(0)
  });

  const handleDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const d = drawRef.current;
    const fl = fluidRef.current;
    const dark = d.isDarkMode;
    const muted = dark ? '#7b8798' : '#64748b';
    const text = dark ? '#a3adbb' : '#475569';
    ctx.clearRect(0, 0, width, height);
    const padL = 38;
    const padR = 14;
    const padT = 20;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const baseY = padT + plotH;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.10)' : 'rgba(15,23,42,0.07)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    }

    const placeholder = (msg: string) => {
      ctx.fillStyle = muted;
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(msg, width / 2, height / 2);
      ctx.textAlign = 'left';
    };

    if (d.activeTab === 'RSA_WAVE') {
      // Last ~60 s of beat-by-beat HR on a true time axis
      const rr = d.beats;
      if (rr.length < 6) {
        fl.rsaMin = NaN;
        fl.rsaMax = NaN;
        return placeholder('Waiting for heartbeats to draw your breathing wave…');
      }
      const t: number[] = [];
      let acc = 0;
      for (const r of rr) {
        acc += r / 1000;
        t.push(acc);
      }
      const windowSec = 60;
      const tEnd = acc;
      const tStart = Math.max(0, tEnd - windowSec);
      const startIdx = Math.max(0, t.findIndex(v => v >= tStart));
      const hr = rr.map(r => 60000 / r);
      const vis = hr.slice(startIdx);
      const targetMinV = Math.min(...vis) - 2;
      const targetMaxV = Math.max(...vis) + 2;
      fl.rsaMin = glide(fl.rsaMin, targetMinV, 3.6, dt);
      fl.rsaMax = glide(fl.rsaMax, targetMaxV, 3.6, dt);
      const minV = Number.isFinite(fl.rsaMin) ? fl.rsaMin : targetMinV;
      const maxV = Number.isFinite(fl.rsaMax) ? fl.rsaMax : targetMaxV;
      const span = Math.max(8, maxV - minV);
      const mapX = (ti: number) => padL + ((ti - tStart) / windowSec) * plotW;
      const mapY = (v: number) => baseY - ((v - minV) / span) * plotH;

      // Shade breath cycles alternately (very soft, static)
      d.rsa.cycles.forEach((c, k) => {
        if (c.endIdx < startIdx) return;
        const x0 = mapX(Math.max(tStart, t[c.startIdx]));
        const x1 = mapX(t[c.endIdx]);
        if (k % 2 === 0) {
          ctx.fillStyle = dark ? 'rgba(94,196,180,0.06)' : 'rgba(13,148,136,0.06)';
          ctx.fillRect(x0, padT, x1 - x0, plotH);
        }
      });

      const meanV = avg(vis);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = dark ? 'rgba(148,163,184,0.3)' : 'rgba(71,85,105,0.3)';
      ctx.beginPath();
      ctx.moveTo(padL, mapY(meanV));
      ctx.lineTo(width - padR, mapY(meanV));
      ctx.stroke();
      ctx.restore();

      const nVis = hr.length - startIdx;
      if (nVis >= 2) {
        if (fl.xs.length < nVis) {
          fl.xs = new Float32Array(nVis);
          fl.ys = new Float32Array(nVis);
        }
        for (let i = 0; i < nVis; i++) {
          fl.xs[i] = mapX(t[startIdx + i]);
          fl.ys[i] = mapY(hr[startIdx + i]);
        }

        const grad = ctx.createLinearGradient(0, padT, 0, baseY);
        grad.addColorStop(0, `${d.statusColor}${dark ? '30' : '22'}`);
        grad.addColorStop(0.75, `${d.statusColor}${dark ? '0d' : '08'}`);
        grad.addColorStop(1, `${d.statusColor}02`);
        ctx.beginPath();
        ctx.moveTo(fl.xs[0], baseY);
        traceMonotoneSpline(ctx, fl.xs, fl.ys, nVis, true);
        ctx.lineTo(fl.xs[nVis - 1], baseY);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        traceMonotoneSpline(ctx, fl.xs, fl.ys, nVis);
        ctx.strokeStyle = d.statusColor;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = dark ? 0.17 : 0.10;
        ctx.lineWidth = 5.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = text;
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(maxV)}`, padL - 5, padT + 9);
      ctx.fillText(`${Math.round(minV)}`, padL - 5, baseY);
      ctx.textAlign = 'left';
      ctx.fillText(
        d.lens === 'INTUITIVE' ? 'Heart rate rising on inhale, falling on exhale (BPM)' : 'Beat-by-beat HR · shaded = detected breath cycles (BPM)',
        padL + 4,
        padT - 6
      );
      ctx.textAlign = 'right';
      ctx.fillText(d.lens === 'INTUITIVE' ? 'last minute' : 'last 60 s', width - padR, height - 6);
      ctx.textAlign = 'left';
      return;
    }

    // ---- PRSA view: superfluid DC + AC curves ----
    const dcCurve = d.prsa?.dcCurve?.length ? d.prsa.dcCurve : d.prsaCurve;
    const acCurve = d.prsa?.acCurve ?? [];
    if (!dcCurve || dcCurve.length < 5) {
      fl.dc.reset();
      fl.ac.reset();
      fl.prsaMin = NaN;
      fl.prsaMax = NaN;
      return placeholder(d.lens === 'INTUITIVE' ? 'Gathering slowing-down beats to draw your brake curve…' : 'Collecting deceleration anchors for PRSA…');
    }

    const nDc = dcCurve.length;
    const maxLen = Math.max(nDc, acCurve.length);
    if (fl.grid.length < maxLen) fl.grid = new Float32Array(maxLen);
    for (let i = 0; i < maxLen; i++) fl.grid[i] = i;

    fl.dc.step(fl.grid.subarray(0, nDc), dcCurve, dt);
    if (acCurve.length >= 5) {
      fl.ac.step(fl.grid.subarray(0, acCurve.length), acCurve, dt);
    } else {
      fl.ac.reset();
    }

    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (let i = 0; i < fl.dc.values.length; i++) {
      const v = fl.dc.values[i];
      if (v < rawMin) rawMin = v;
      if (v > rawMax) rawMax = v;
    }
    for (let i = 0; i < fl.ac.values.length; i++) {
      const v = fl.ac.values[i];
      if (v < rawMin) rawMin = v;
      if (v > rawMax) rawMax = v;
    }
    if (!Number.isFinite(rawMin)) {
      rawMin = -6;
      rawMax = 6;
    }
    const targetMinC = rawMin - 4;
    const targetMaxC = rawMax + 4;
    fl.prsaMin = glide(fl.prsaMin, targetMinC, 3.8, dt);
    fl.prsaMax = glide(fl.prsaMax, targetMaxC, 3.8, dt);
    const minC = Number.isFinite(fl.prsaMin) ? fl.prsaMin : targetMinC;
    const maxC = Number.isFinite(fl.prsaMax) ? fl.prsaMax : targetMaxC;
    const span = Math.max(12, maxC - minC);
    const L = Math.floor(nDc / 2);
    const mapX = (i: number) => padL + (i / (nDc - 1)) * plotW;
    const mapY = (v: number) => baseY - ((v - minC) / span) * plotH;

    const anchorX = mapX(L);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(217,178,106,0.6)';
    ctx.beginPath();
    ctx.moveTo(anchorX, padT);
    ctx.lineTo(anchorX, baseY);
    ctx.stroke();
    ctx.restore();

    const drawCurve = (vals: ArrayLike<number>, color: string, dashed = false, withFill = false) => {
      const n = vals.length;
      if (n < 5) return;
      if (fl.xs.length < n) {
        fl.xs = new Float32Array(n);
        fl.ys = new Float32Array(n);
      }
      for (let i = 0; i < n; i++) {
        fl.xs[i] = mapX(i);
        fl.ys[i] = mapY(vals[i]);
      }
      ctx.save();
      ctx.globalAlpha = d.prsaCalibrating ? 0.45 : 1;

      if (withFill) {
        const grad = ctx.createLinearGradient(0, padT, 0, baseY);
        grad.addColorStop(0, `${color}${dark ? '34' : '24'}`);
        grad.addColorStop(0.75, `${color}${dark ? '10' : '0a'}`);
        grad.addColorStop(1, `${color}02`);
        ctx.beginPath();
        ctx.moveTo(fl.xs[0], baseY);
        traceMonotoneSpline(ctx, fl.xs, fl.ys, n, true);
        ctx.lineTo(fl.xs[n - 1], baseY);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      if (!dashed) {
        ctx.beginPath();
        traceMonotoneSpline(ctx, fl.xs, fl.ys, n);
        ctx.strokeStyle = color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.save();
        ctx.globalAlpha *= dark ? 0.2 : 0.12;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.restore();
        ctx.lineWidth = 2.15;
        ctx.stroke();
      } else {
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        traceMonotoneSpline(ctx, fl.xs, fl.ys, n);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.9;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (L < n) {
        ctx.beginPath();
        ctx.arc(mapX(L), mapY(vals[L]), 3.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = dark ? '#070a11' : '#f8fafc';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
      ctx.restore();
    };
    if (fl.ac.values.length >= 5) drawCurve(fl.ac.values, '#d9b26a', true, false);
    drawCurve(fl.dc.values, '#6fb7d6', false, true);

    ctx.font = '10px monospace';
    ctx.fillStyle = text;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(maxC)}`, padL - 5, padT + 9);
    ctx.fillText(`${Math.round(minC)}`, padL - 5, baseY);
    ctx.textAlign = 'left';
    const plainCurve = d.lens === 'INTUITIVE';
    ctx.fillText(
      plainCurve ? 'Average heartbeat gap around each slow-down and speed-up (ms)' : 'PRSA RR average around anchors (ms, mean-centred)',
      padL + 4,
      padT - 6
    );
    ctx.fillStyle = '#6fb7d6';
    ctx.fillText(plainCurve ? '— brake' : '— DC', padL + 4, height - 6);
    ctx.fillStyle = '#d9b26a';
    ctx.fillText(plainCurve ? '- - accelerator' : '- - AC', padL + 58, height - 6);
    ctx.fillStyle = text;
    ctx.textAlign = 'center';
    ctx.fillText(plainCurve ? `centre = the moment · ±${PRSA_HALF_WINDOW} beats` : `t = 0 · ±${PRSA_HALF_WINDOW} beats`, anchorX, height - 18);
    ctx.textAlign = 'right';
    ctx.fillText(plainCurve ? `${d.anchors} slow-downs` : `${d.anchors} anchors`, width - padR, height - 6);
    ctx.textAlign = 'left';
    if (d.prsaCalibrating) {
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.fillText(
        plainCurve ? `Still learning · needs ${PRSA_MIN_ANCHORS}+ slow-downs for a solid reading` : `Calibrating · need ${PRSA_MIN_ANCHORS}+ anchors for a reliable DC`,
        width / 2,
        padT + 14
      );
      ctx.textAlign = 'left';
    }
  }, []);

  // ---- Lens-aware copy ----
  const L = {
    INTUITIVE: {
      rmssd: 'Calm reserve',
      rsa: 'Breath wave size',
      dc: 'Brake strength',
      ac: 'Accelerator pull',
      vi: 'Calm-to-pace ratio',
      slope: 'Breath–calm link',
      cue: 'Let each exhale be a little longer than the inhale. The brake works on the out-breath.'
    },
    CLASSICAL: {
      rmssd: 'RMSSD',
      rsa: 'RSA amplitude',
      dc: 'Decel Capacity (DC)',
      ac: 'Accel Capacity (AC)',
      vi: 'Vagal Index',
      slope: 'RSA–RR slope',
      cue: `DC ${dc.toFixed(1)} ms over ${anchors} anchors. Prolonged exhalation increases beat-to-beat vagal deceleration; resonance near ${resonantFreq.toFixed(1)} br/min maximises RSA.`
    },
    FRONTIER: {
      rmssd: 'Vagal reservoir',
      rsa: 'Respiratory phase gain',
      dc: 'Damping torque (DC)',
      ac: 'Drive torque (AC)',
      vi: 'Tone index',
      slope: 'Phase-coupling slope',
      cue: 'A deep, stable DC acts as a damping gate on cardiac timing, letting breath-locked harmonics propagate cleanly through the baroreflex loop.'
    }
  }[lens];

  const delta = (cur: number, prev?: number, digits = 1) => {
    if (prev === undefined) return null;
    const dv = cur - prev;
    const sign = dv > 0 ? '+' : '';
    return <span className={dv >= 0 ? 'text-teal-400/80' : 'text-rose-300/80'}> ({sign}{dv.toFixed(digits)})</span>;
  };

  const gaugePct = Math.max(0, Math.min(100, (dc / 10) * 100));
  const tabBtn = (tab: ViewTab, label: string) => (
    <button
      type="button"
      onClick={() => setActiveTab(tab)}
      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
        activeTab === tab
          ? isDarkMode
            ? 'bg-slate-800 text-teal-300'
            : 'bg-white text-slate-900 shadow-sm'
          : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {label}
    </button>
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Your Calming Brake', empirical: 'Vagal Dynamics & PRSA Brake' }}
      subtitle={lens === 'INTUITIVE' ? `How well your body slows your heart on each out-breath · ${statusLabel}` : `RSA · Bauer PRSA · ${statusLabel}`}
      icon={<Activity className="w-4 h-4 text-teal-400" />}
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
          label={lens === 'INTUITIVE' ? 'Brake' : 'DC'}
          value={prsaCalibrating ? '--' : dc.toFixed(1)}
          unit="ms"
          accentColor={statusColor}
        />
      }
      coachingPrefix={statusLabel}
      coachingAccentColor={statusColor}
      coachingCue={L.cue}
    >
      <div className="flex flex-col gap-4">
        {/* View tabs · recorder · sound */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={`inline-flex items-center p-0.5 rounded-lg border ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
            {tabBtn('RSA_WAVE', lens === 'INTUITIVE' ? 'Breathing Wave' : 'RSA Wave')}
            {tabBtn('PRSA_CURVE', lens === 'INTUITIVE' ? 'Brake Curve' : 'PRSA DC / AC')}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => moduleAudioEngine.toggle(id)}
              aria-pressed={isSoundOn}
              title={
                isSoundOn
                  ? lens === 'INTUITIVE' ? 'Turn the sound off' : 'Mute module sound'
                  : lens === 'INTUITIVE' ? 'Play a soft hum on each out-breath (off by default)' : 'Play soft exhale drone (off by default)'
              }
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                isSoundOn
                  ? 'bg-teal-500/15 border-teal-500/50 text-teal-200'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-300'
                    : 'bg-slate-100 border-slate-300 text-slate-700'
              }`}
            >
              {isSoundOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
              {isSoundOn ? 'Sound on' : 'Muted'}
            </button>
            <button
              type="button"
              onClick={toggleRecording}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                isRecording
                  ? 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-teal-500/60'
                    : 'bg-slate-100 border-slate-300 text-slate-800'
              }`}
            >
              {isRecording ? <Square size={11} fill="currentColor" /> : <Circle size={11} className="text-rose-300" />}
              {isRecording ? `Stop · ${elapsedSec}s` : lens === 'INTUITIVE' ? 'Record a session' : 'Record Block'}
            </button>
          </div>
        </div>

        {/* Canvas */}
        <div className={`w-full h-52 rounded-xl border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
          <CanvasStage
            mode="continuous"
            maxFps={60}
            redrawKey={`${activeTab}-${beats.length}-${beats[beats.length - 1] ?? 0}-${anchors}-${bandIdx}-${isDarkMode}-${lens}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={
              lens === 'INTUITIVE'
                ? activeTab === 'RSA_WAVE' ? 'Your heart rate rising and falling with each breath' : 'Your brake and accelerator curves'
                : activeTab === 'RSA_WAVE' ? 'Beat-by-beat heart rate with breath cycles' : 'PRSA deceleration and acceleration curves'
            }
          />
        </div>

        {/* Bauer DC risk-band gauge (slow eased marker, no flashing) */}
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-[10px] font-mono text-slate-400">
            <span>{lens === 'INTUITIVE' ? 'Brake strength' : 'DC risk bands (Bauer 2006)'}</span>
            <span>{prsaCalibrating ? (lens === 'INTUITIVE' ? `learning ${anchors}/${PRSA_MIN_ANCHORS}` : `${anchors}/${PRSA_MIN_ANCHORS} anchors`) : `${dc.toFixed(1)} ms`}</span>
          </div>
          <div className="relative h-2.5 rounded-full overflow-hidden flex">
            <div style={{ width: '25%', background: 'rgba(224,122,138,0.35)' }} />
            <div style={{ width: '20%', background: 'rgba(217,178,106,0.35)' }} />
            <div style={{ width: '55%', background: 'rgba(94,196,180,0.30)' }} />
            <div
              className="absolute top-0 h-full w-1 rounded-full bg-white/90"
              style={{ left: `calc(${gaugePct}% - 2px)`, transition: 'left 1.6s ease-out', opacity: prsaCalibrating ? 0.35 : 1 }}
            />
          </div>
          <div className="flex text-[9px] font-mono text-slate-500">
            <span style={{ width: '25%' }}>{lens === 'INTUITIVE' ? 'light' : '0'}</span>
            <span style={{ width: '20%' }}>{lens === 'INTUITIVE' ? 'medium' : '2.5'}</span>
            <span style={{ width: '55%' }}>{lens === 'INTUITIVE' ? 'strong →' : '4.5 ms → 10'}</span>
          </div>
        </div>

        {/* Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <MetricReadout label={L.rmssd} value={liveRmssd.toFixed(1)} unit="ms" sublabel={lens === 'INTUITIVE' ? 'how much your beats vary' : 'beat-to-beat variability'} accentColor="#5ec4b4" isDarkMode={isDarkMode} />
          <MetricReadout
            label={L.rsa}
            value={rsa.amplitudeMs > 0 ? rsa.amplitudeMs.toFixed(0) : '--'}
            unit="ms"
            sublabel={
              rsa.breathRateBpm > 0
                ? lens === 'INTUITIVE'
                  ? `heart rate swings ${rsa.amplitudeBpm.toFixed(1)} · ${rsa.breathRateBpm.toFixed(1)} breaths/min`
                  : `${rsa.amplitudeBpm.toFixed(1)} bpm swing · ${rsa.breathRateBpm.toFixed(1)} br/min`
                : lens === 'INTUITIVE'
                  ? 'finding your breaths…'
                  : 'detecting breaths…'
            }
            accentColor="#6fb7d6"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.dc}
            value={prsaCalibrating ? '--' : dc.toFixed(1)}
            unit="ms"
            sublabel={
              lens === 'INTUITIVE'
                ? prsaCalibrating ? `still learning ${anchors}/${PRSA_MIN_ANCHORS}` : 'higher = stronger calming'
                : prsaCalibrating ? `calibrating ${anchors}/${PRSA_MIN_ANCHORS}` : `${anchors} anchors`
            }
            accentColor={statusColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.ac}
            value={prsaCalibrating ? '--' : ac.toFixed(1)}
            unit="ms"
            sublabel={lens === 'INTUITIVE' ? 'the speed-up side (usually below 0)' : 'sympathetic pull (normally negative)'}
            accentColor="#d9b26a"
            isDarkMode={isDarkMode}
          />
          <MetricReadout label={L.vi} value={vagalEfficiency.toFixed(1)} unit="%" sublabel={lens === 'INTUITIVE' ? 'calm compared with heart pace' : 'RMSSD ÷ mean RR'} accentColor="#8fa6d8" isDarkMode={isDarkMode} />
          <MetricReadout
            label={L.slope}
            value={rsa.couplingSlope !== null ? rsa.couplingSlope.toFixed(2) : '--'}
            unit={lens === 'INTUITIVE' ? undefined : 'ms/ms'}
            sublabel={
              rsa.couplingSlope !== null
                ? lens === 'INTUITIVE'
                  ? `from ${rsa.cycles.length} breaths · higher = tighter link`
                  : `R² ${(rsa.couplingR2 ?? 0).toFixed(2)} · ${rsa.cycles.length} breaths`
                : `needs ${RSA_MIN_CYCLES_FOR_SLOPE} breaths (${rsa.cycles.length})`
            }
            accentColor="#a78bcf"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Kiviniemi V_index (saturation-free), Coumel HR-HRV Harmony & ATREC Beat-Domain Oscillations */}
        {bivariateAutonomic?.ready && (
          <div className="flex flex-col gap-2">
            {bivariateAutonomic.vagalSaturationRatio > 0.7 && (
              <div
                className={`rounded-lg border px-3 py-1.5 text-[11px] ${
                  isDarkMode ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <strong>ACh Receptor Saturation Plateau ({Math.round(bivariateAutonomic.vagalSaturationRatio * 100)}%):</strong>{' '}
                High resting vagal tone can cause raw HF/RMSSD to plateau or drop; rely on Kiviniemi V_index (82%–92% max RR window) below.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <MetricReadout
                label={lens === 'INTUITIVE' ? 'True Vagal Reserve (V_index)' : 'Kiviniemi V_index · PLF'}
                value={bivariateAutonomic.vIndex.toFixed(2)}
                unit="ln"
                sublabel={`PLF ${bivariateAutonomic.plfHz.toFixed(3)} Hz · sat ${Math.round(bivariateAutonomic.vagalSaturationRatio * 100)}%`}
                accentColor="#2dd4bf"
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={lens === 'INTUITIVE' ? 'Heart Rate–Calm Harmony' : 'Coumel HR–HRV Harmony'}
                value={bivariateAutonomic.coumelHarmonyR.toFixed(2)}
                unit="r"
                sublabel={`slope ${bivariateAutonomic.coumelHarmonySlope.toFixed(2)} · CV ${bivariateAutonomic.coumelCvPct.toFixed(1)}%`}
                accentColor="#38bdf8"
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={lens === 'INTUITIVE' ? 'Fast vs Slow Beat Waves' : 'ATREC Beat Oscillations'}
                value={`${bivariateAutonomic.atrecSoMs.toFixed(0)} / ${bivariateAutonomic.atrecLoMs.toFixed(0)}`}
                unit="ms"
                sublabel={`SO (2–4b) / LO (8–15b) · ratio ${bivariateAutonomic.atrecRatio.toFixed(2)}`}
                accentColor="#a78bcf"
                isDarkMode={isDarkMode}
              />
            </div>
          </div>
        )}

        {/* Block report with before/after comparison */}
        {report && (
          <div className={`rounded-lg border p-3 flex flex-col gap-2 ${isDarkMode ? 'bg-slate-900/90 border-teal-500/30' : 'bg-teal-50 border-teal-200'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-400">
                <FileText size={13} />
                <span>
                  {lens === 'INTUITIVE' ? 'Session' : 'Block'} ({report.durationSec}s · ~{report.approxBeats} beats){prevReport ? (lens === 'INTUITIVE' ? ' vs last time' : ' vs previous') : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={saveToMemory} disabled={savedToMemory} className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-[11px] text-slate-300 hover:text-white disabled:opacity-60">
                  {savedToMemory ? <Check size={11} /> : <Save size={11} />} {savedToMemory ? 'Saved' : lens === 'INTUITIVE' ? 'Save' : 'Save to Memory'}
                </button>
                <button type="button" onClick={exportCsv} className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-[11px] text-slate-300 hover:text-white">
                  <Download size={11} /> {lens === 'INTUITIVE' ? 'Spreadsheet' : 'CSV'}
                </button>
                <button type="button" onClick={exportJson} className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-[11px] text-slate-300 hover:text-white">
                  <Download size={11} /> {lens === 'INTUITIVE' ? 'Data file' : 'JSON'}
                </button>
                <button type="button" onClick={() => setReport(null)} className="text-slate-400 hover:text-slate-200" aria-label={lens === 'INTUITIVE' ? 'Close' : 'Dismiss block report'}>
                  <X size={13} />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div>
                <span className="text-slate-400 block">{lens === 'INTUITIVE' ? 'Calm reserve' : 'Mean RMSSD'}</span>
                <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>{report.meanRmssd.toFixed(1)} ms</span>
                {delta(report.meanRmssd, prevReport?.meanRmssd)}
              </div>
              <div>
                <span className="text-slate-400 block">{lens === 'INTUITIVE' ? 'Brake / accelerator' : 'Mean DC / AC'}</span>
                <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                  {report.meanDc.toFixed(1)} / {report.meanAc.toFixed(1)}
                </span>
                {delta(report.meanDc, prevReport?.meanDc)}
              </div>
              <div>
                <span className="text-slate-400 block">{lens === 'INTUITIVE' ? 'Breath wave size' : 'RSA amplitude'}</span>
                <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>{report.meanRsaMs.toFixed(0)} ms</span>
                {delta(report.meanRsaMs, prevReport?.meanRsaMs, 0)}
              </div>
              <div>
                <span className="text-slate-400 block">{lens === 'INTUITIVE' ? 'Breaths/min · calm' : 'Breath · Coherence'}</span>
                <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                  {report.meanBreathRate > 0 ? report.meanBreathRate.toFixed(1) : '--'} br/m · {report.meanCoherence.toFixed(0)}%
                </span>
              </div>
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Bauer PRSA, Kiviniemi V_index, Coumel Harmony & ATREC"
          classicalBody="PRSA separates vagal deceleration (DC) from sympathetic acceleration (AC). At very high vagal tone, sinoatrial ACh receptors saturate so raw HF/RMSSD paradoxically flattens — Kiviniemi's V_index evaluates vagal modulation inside the linear 82%–92% max RR window alongside Prevalent Low Frequency (PLF). Coumel Harmony evaluates RR-vs-HRV covariance in pulse-interval (ms) space, while ATREC isolates beat-domain Short (SO: 2–4 beats) vs Long (LO: 8–15 beats) oscillations."
          classicalFormula="DC = [X(0)+X(1)−X(−1)−X(−2)]/4 · V_index = ln(HF_linear_window) · ATREC SO(2–4b) vs LO(8–15b)"
          frontierTitle="Cholinergic Anti-Inflammatory Reflex & Ventral Damping Gate"
          frontierBody="Efferent vagus fibers don't just slow the sinoatrial node: Tracey's Cholinergic Anti-Inflammatory Reflex releases acetylcholine onto splenic macrophage α7nAChR receptors, dampening TNF-α, IL-1β, IL-6, and HMGB1. Deep DC and un-saturated V_index mark an intact ventral damping gate."
          frontierCitation="Bauer (2006) · Kiviniemi (2004) · Coumel (1995) · Tracey (2002) Nature"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
