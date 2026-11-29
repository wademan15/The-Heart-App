import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Crosshair,
  Download,
  FileSpreadsheet,
  Magnet,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  Volume2,
  VolumeX
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { audioArbiter, createAudioContext } from '../../services/audioArbiter';
import {
  EcgAnalysis,
  EcgFilterMode,
  EcgProcessor,
  EcgStripData,
  NotchHz,
  QualityLevel,
  defaultNotchForLocale,
  lowerBound
} from '../../services/ecgDsp';
import { Caliper, GainMmPerMv, drawEcgStrip, drawOverview, drawTemplate } from './ecg/ecgRender';
import type { DiagnosticsMetrics } from '../../types';
import { QtviReadoutStrip } from './research/ResearchTelemetryStrips';

interface EcgSample {
  i: number;
  v: number;
}

interface EcgModuleProps {
  id: string;
  index: number;
  ecgBuffer: React.MutableRefObject<EcgSample[]>;
  isPolar: boolean;
  isSimulating: boolean;
  bpm: number;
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

type SweepMode = 'ERASE' | 'SCROLL';

const WINDOW_MS = 4000; // 4 s across the strip = 100 mm at 25 mm/s
const AUDIO_ID = 'ecg_qrs_click';
const SNAP_MS = 60;

const LENS_TEXT: Record<
  ScienceLens,
  {
    hr: string;
    rr: string;
    qrs: string;
    pr: string;
    qtc: string;
    quality: string;
    qrsHint: string;
    prHint: string;
    qtcHint: string;
    cue: string;
    templateTitle: string;
    tpl: { pr: string; qrs: string; qt: string };
  }
> = {
  INTUITIVE: {
    hr: 'Heart Rate',
    rr: 'Beat Spacing',
    qrs: 'Spark Width',
    pr: 'Top-to-Bottom Delay',
    qtc: 'Recharge Time',
    quality: 'Signal',
    qrsHint: 'usually under 120 ms',
    prHint: 'usually 120–200 ms',
    qtcHint: 'usually 350–450 ms',
    cue: 'Sit still and breathe easy. The averaged beat below sharpens as more beats come in. Freeze to measure any two points yourself.',
    templateTitle: 'Your Typical Beat',
    tpl: { pr: 'Delay', qrs: 'Spark', qt: 'Recharge' }
  },
  CLASSICAL: {
    hr: 'Heart Rate',
    rr: 'R–R Interval',
    qrs: 'QRS Duration',
    pr: 'PR Interval',
    qtc: 'QTc (Bazett)',
    quality: 'Signal Quality',
    qrsHint: 'ref < 120 ms',
    prHint: 'ref 120–200 ms',
    qtcHint: 'ref 350–450 ms',
    cue: 'Intervals come from a 10-beat median template (tangent-method T end). Freeze and place calipers to verify manually; enable March-Out to check R–R regularity.',
    templateTitle: 'Median Beat Template',
    tpl: { pr: 'PR', qrs: 'QRS', qt: 'QT' }
  },
  FRONTIER: {
    hr: 'Dipole Rate',
    rr: 'Dipole Cycle',
    qrs: 'Depolarization Front',
    pr: 'Atrial → Ventricular Relay',
    qtc: 'Repolarization Window',
    quality: 'Field Coherence',
    qrsHint: 'wavefront sweep time',
    prHint: 'AV-node hold',
    qtcHint: 'rate-corrected recovery',
    cue: 'Each QRS is the strongest rhythmic electric dipole in the body. Watch how the averaged waveform holds its shape as breath and attention shift.',
    templateTitle: 'Averaged Dipole Signature',
    tpl: { pr: 'PR', qrs: 'QRS', qt: 'QT' }
  }
};

const QUALITY_STYLE: Record<QualityLevel, { label: string; color: string }> = {
  GOOD: { label: 'Good', color: '#34d399' },
  FAIR: { label: 'Fair', color: '#fbbf24' },
  POOR: { label: 'Poor', color: '#fb7185' },
  NO_SIGNAL: { label: 'No Signal', color: '#64748b' }
};

const fmt = (v: number | null | undefined) => (v === null || v === undefined || !isFinite(v) ? '--' : Math.round(v));

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};

const interpAt = (t: number[], v: number[], target: number): number => {
  const i = lowerBound(t, target);
  if (i <= 0) return v[0] ?? 0;
  if (i >= t.length) return v[v.length - 1] ?? 0;
  const f = (target - t[i - 1]) / Math.max(1e-6, t[i] - t[i - 1]);
  return v[i - 1] + (v[i] - v[i - 1]) * f;
};

export const EcgModule: React.FC<EcgModuleProps> = ({
  id,
  index,
  ecgBuffer,
  isPolar,
  isSimulating,
  bpm,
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
  theme,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const L = LENS_TEXT[globalLens] ?? LENS_TEXT.CLASSICAL;

  const [gain, setGain] = useState<GainMmPerMv>(10);
  const [filterMode, setFilterMode] = useState<EcgFilterMode>('MONITOR');
  const [notch, setNotch] = useState<NotchHz>(() => defaultNotchForLocale());
  const [sweepMode, setSweepMode] = useState<SweepMode>('ERASE');
  const [frozen, setFrozen] = useState<EcgStripData | null>(null);
  const [viewEndT, setViewEndT] = useState(0);
  const [caliperA, setCaliperA] = useState<Caliper | null>(null);
  const [caliperB, setCaliperB] = useState<Caliper | null>(null);
  const [snap, setSnap] = useState(true);
  const [marchOut, setMarchOut] = useState(false);
  const [clickOn, setClickOn] = useState(false);
  const [analysis, setAnalysis] = useState<EcgAnalysis | null>(null);

  const isFrozen = frozen !== null;
  const procRef = useRef<EcgProcessor>(new EcgProcessor(isPolar ? 130 : 50));
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<'A' | 'B' | null>(null);

  const stateRef = useRef({ gain, sweepMode, frozen, viewEndT, caliperA, caliperB, marchOut, isDarkMode });
  stateRef.current = { gain, sweepMode, frozen, viewEndT, caliperA, caliperB, marchOut, isDarkMode };

  // ----------------------------------------------------------------------------
  // Optional QRS click (OFF by default, arbitrated, 1-click mute)
  // ----------------------------------------------------------------------------
  const audioCtxRef = useRef<AudioContext | null>(null);
  const clickOnRef = useRef(false);
  clickOnRef.current = clickOn && !isFrozen;

  const silenceClick = useCallback(() => {
    setClickOn(false);
    audioArbiter.release(AUDIO_ID);
    audioCtxRef.current?.suspend().catch(() => undefined);
  }, []);

  useEffect(() => {
    const unregister = audioArbiter.register(AUDIO_ID, 'SYNTH', () => {
      setClickOn(false);
      audioCtxRef.current?.suspend().catch(() => undefined);
    });
    return () => {
      unregister();
      audioCtxRef.current?.close().catch(() => undefined);
      audioCtxRef.current = null;
    };
  }, []);

  const startClick = useCallback(() => {
    if (!audioCtxRef.current) audioCtxRef.current = createAudioContext();
    const ac = audioCtxRef.current;
    if (!ac) return;
    ac.resume().catch(() => undefined);
    audioArbiter.claim(AUDIO_ID);
    setClickOn(true);
  }, []);

  const toggleClick = useCallback(() => {
    if (clickOn) silenceClick();
    else startClick();
  }, [clickOn, silenceClick, startClick]);

  useEffect(() => {
    if (!isPowered && clickOn) silenceClick();
  }, [isPowered, clickOn, silenceClick]);

  const playClick = useCallback(() => {
    const ac = audioCtxRef.current;
    if (!ac || ac.state !== 'running') return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.05, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(g).connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }, []);

  // ----------------------------------------------------------------------------
  // Processing loop: ingest shared buffer at 10 Hz, publish analysis at 1 Hz
  // ----------------------------------------------------------------------------
  useEffect(() => {
    procRef.current.onBeat = () => {
      if (clickOnRef.current) playClick();
    };
  }, [playClick]);

  useEffect(() => {
    procRef.current.setFilter(filterMode, notch);
  }, [filterMode, notch]);

  useEffect(() => {
    if (!isPowered) return;
    const proc = procRef.current;
    let ticks = 0;
    const id = window.setInterval(() => {
      const buf = ecgBuffer.current || [];
      // Sample-rate hint: Polar PMD is a fixed 130 Hz; otherwise estimate from timestamps.
      if (ticks % 20 === 0) {
        if (isPolar) proc.setFsHint(130);
        else if (buf.length > 60) {
          const n = buf.length;
          const span = buf[n - 1].i - buf[n - 60].i;
          if (span > 0) proc.setFsHint((59 * 1000) / span);
        }
      }
      proc.ingest(buf);
      if (ticks % 10 === 0) setAnalysis(proc.analyze());
      ticks++;
    }, 100);
    return () => window.clearInterval(id);
  }, [isPowered, isPolar, ecgBuffer]);

  // ----------------------------------------------------------------------------
  // Freeze / scrollback
  // ----------------------------------------------------------------------------
  const toggleFreeze = useCallback(() => {
    setCaliperA(null);
    setCaliperB(null);
    if (frozen) {
      setFrozen(null);
      return;
    }
    const snapData = procRef.current.snapshot();
    setFrozen(snapData);
    setViewEndT(snapData.t.length ? snapData.t[snapData.t.length - 1] : 0);
  }, [frozen]);

  const frozenRange = useMemo(() => {
    if (!frozen || frozen.t.length < 2) return null;
    const first = frozen.t[0];
    const last = frozen.t[frozen.t.length - 1];
    return { min: Math.min(last, first + WINDOW_MS), max: last, first, last };
  }, [frozen]);

  // ----------------------------------------------------------------------------
  // Calipers (drag, snap-to-R, march-out)
  // ----------------------------------------------------------------------------
  const pointToCaliper = useCallback(
    (clientX: number): Caliper | null => {
      if (!frozen || frozen.t.length < 4 || !stageWrapRef.current) return null;
      const rect = stageWrapRef.current.getBoundingClientRect();
      const xNorm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      let t = viewEndT - WINDOW_MS + xNorm * WINDOW_MS;
      if (snap && frozen.peaks.length) {
        let best = Infinity;
        let bestT = t;
        for (const p of frozen.peaks) {
          const d = Math.abs(p.t - t);
          if (d < best) {
            best = d;
            bestT = p.t;
          }
        }
        if (best <= SNAP_MS) t = bestT;
      }
      return { t, v: interpAt(frozen.t, frozen.disp, t) };
    },
    [frozen, viewEndT, snap]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!frozen || !stageWrapRef.current) return;
    const rect = stageWrapRef.current.getBoundingClientRect();
    const toX = (t: number) => ((t - (viewEndT - WINDOW_MS)) / WINDOW_MS) * rect.width + rect.left;
    const hit = (c: Caliper | null) => c && Math.abs(toX(c.t) - e.clientX) < 14;
    const pt = pointToCaliper(e.clientX);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit(caliperB)) {
      dragRef.current = 'B';
      setCaliperB(pt);
    } else if (hit(caliperA)) {
      dragRef.current = 'A';
      setCaliperA(pt);
    } else if (!caliperA || caliperB) {
      dragRef.current = 'A';
      setCaliperA(pt);
      setCaliperB(null);
    } else {
      dragRef.current = 'B';
      setCaliperB(pt);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const pt = pointToCaliper(e.clientX);
    if (!pt) return;
    if (dragRef.current === 'A') setCaliperA(pt);
    else setCaliperB(pt);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // ----------------------------------------------------------------------------
  // Drawing
  // ----------------------------------------------------------------------------
  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const s = stateRef.current;
    const proc = procRef.current;
    if (s.frozen) {
      drawEcgStrip(ctx, width, height, {
        t: s.frozen.t,
        v: s.frozen.disp,
        peaks: s.frozen.peaks,
        windowMs: WINDOW_MS,
        gain: s.gain,
        dark: s.isDarkMode,
        sweep: false,
        viewEndT: s.viewEndT,
        caliperA: s.caliperA,
        caliperB: s.caliperB,
        marchOut: s.marchOut
      });
      return;
    }
    const lastT = proc.t.length ? proc.t[proc.t.length - 1] : 0;
    drawEcgStrip(ctx, width, height, {
      t: proc.t,
      v: proc.disp,
      peaks: proc.peaks,
      windowMs: WINDOW_MS,
      gain: s.gain,
      dark: s.isDarkMode,
      sweep: s.sweepMode === 'ERASE',
      viewEndT: lastT,
      emptyMessage: 'Awaiting single-lead ECG (Polar H10 PMD or simulator)'
    });
  };

  const handleDrawTemplate = ({ ctx, width, height }: CanvasDrawContext) => {
    drawTemplate(ctx, width, height, analysis?.template ?? null, stateRef.current.gain, stateRef.current.isDarkMode, L.tpl);
  };

  const handleDrawOverview = ({ ctx, width, height }: CanvasDrawContext) => {
    const f = stateRef.current.frozen;
    if (!f) return;
    drawOverview(ctx, width, height, f.t, f.disp, f.peaks, stateRef.current.viewEndT - WINDOW_MS, stateRef.current.viewEndT, stateRef.current.isDarkMode);
  };

  const overviewWrapRef = useRef<HTMLDivElement>(null);
  const overviewDragRef = useRef(false);
  const seekOverview = (clientX: number) => {
    if (!frozenRange || !overviewWrapRef.current) return;
    const rect = overviewWrapRef.current.getBoundingClientRect();
    const xNorm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const center = frozenRange.first + xNorm * (frozenRange.last - frozenRange.first);
    setViewEndT(Math.max(frozenRange.min, Math.min(frozenRange.max, center + WINDOW_MS / 2)));
  };

  // ----------------------------------------------------------------------------
  // Export
  // ----------------------------------------------------------------------------
  const plain = globalLens === 'INTUITIVE';
  const sourceLabel = plain
    ? isPolar ? 'Polar H10 chest strap' : isSimulating ? 'Demo mode' : 'Waiting for a sensor'
    : isPolar ? 'Polar H10 PMD · 130 Hz' : isSimulating ? 'Simulator' : 'Standby';
  const filterLabel =
    filterMode === 'MONITOR' ? 'Monitor 0.5–40 Hz' : filterMode === 'DIAGNOSTIC' ? 'Diagnostic 0.05–40 Hz' : 'Raw (unfiltered)';
  const notchLabel = notch ? `${notch} Hz notch` : 'no notch';

  const exportPng = () => {
    const data = frozen ?? procRef.current.snapshot();
    if (data.t.length < 3) return;
    const end = frozen ? viewEndT : data.t[data.t.length - 1];
    const W = 1600;
    const headerH = 64;
    const stripH = 520;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = headerH + stripH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = isDarkMode ? '#05080f' : '#ffffff';
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = isDarkMode ? '#e2e8f0' : '#0f172a';
    ctx.font = 'bold 18px ui-monospace, monospace';
    ctx.fillText('Lead-I Rhythm Strip', 16, 26);
    ctx.font = '13px ui-monospace, monospace';
    ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
    const a = analysis;
    ctx.fillText(
      `${new Date(end).toLocaleString()} · ${sourceLabel} · ${filterLabel} · ${notchLabel} · HR ${fmt(a?.hrBpm)} bpm · RR ${fmt(a?.rrMs)} · QRS ${fmt(a?.qrsMs)} · PR ${fmt(a?.prMs)} · QT ${fmt(a?.qtMs)} · QTcB ${fmt(a?.qtcBazett)} · QTcF ${fmt(a?.qtcFridericia)} ms`,
      16,
      50
    );
    ctx.save();
    ctx.translate(0, headerH);
    drawEcgStrip(ctx, W, stripH, {
      t: data.t,
      v: data.disp,
      peaks: data.peaks,
      windowMs: WINDOW_MS,
      gain,
      dark: isDarkMode,
      sweep: false,
      viewEndT: end,
      caliperA: frozen ? caliperA : null,
      caliperB: frozen ? caliperB : null,
      marchOut
    });
    ctx.restore();
    canvas.toBlob(blob => {
      if (blob) downloadBlob(blob, `ecg-strip-${new Date(end).toISOString().replace(/[:.]/g, '-')}.png`);
    }, 'image/png');
  };

  const exportCsv = () => {
    const data = frozen ?? procRef.current.snapshot();
    if (data.t.length < 3) return;
    // Flag the sample nearest each (sub-sample refined) R peak.
    const peakSet = new Set<number>();
    for (const p of data.peaks) {
      const i = lowerBound(data.t, p.t);
      const j = i > 0 && (i >= data.t.length || p.t - data.t[i - 1] < data.t[i] - p.t) ? i - 1 : i;
      if (j >= 0 && j < data.t.length) peakSet.add(j);
    }
    const t0 = data.t[0];
    const lines = [
      `# Lead-I ECG export · ${sourceLabel} · fs≈${procRef.current.fs.toFixed(1)} Hz · ${filterLabel} · ${notchLabel}`,
      'time_ms,epoch_ms,raw_mv,filtered_mv,r_peak'
    ];
    for (let i = 0; i < data.t.length; i++) {
      lines.push(
        `${(data.t[i] - t0).toFixed(1)},${Math.round(data.t[i])},${data.raw[i].toFixed(4)},${data.disp[i].toFixed(4)},${peakSet.has(i) ? 1 : 0}`
      );
    }
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), `ecg-${new Date(data.t[data.t.length - 1]).toISOString().replace(/[:.]/g, '-')}.csv`);
  };

  // ----------------------------------------------------------------------------
  // Derived readouts
  // ----------------------------------------------------------------------------
  const dtMs = caliperA && caliperB ? Math.abs(caliperB.t - caliperA.t) : null;
  const dvMv = caliperA && caliperB ? caliperB.v - caliperA.v : null;
  const caliperRate = dtMs && dtMs > 150 ? Math.round(60000 / dtMs) : null;

  const hr = analysis?.hrBpm ?? (bpm > 0 ? bpm : null);
  const quality = analysis?.quality;
  const qStyle = QUALITY_STYLE[quality?.level ?? 'NO_SIGNAL'];

  const coachingCue =
    dtMs !== null && plain
      ? `Your two points are ${Math.round(dtMs)} ms apart${caliperRate ? `, like a heart rate of ${caliperRate} beats a minute` : ''}.`
      : dtMs !== null
      ? `Caliper span ${Math.round(dtMs)} ms${caliperRate ? ` (≈ ${caliperRate} BPM)` : ''}, ${dvMv !== null ? `${dvMv >= 0 ? '+' : ''}${dvMv.toFixed(2)} mV` : ''}.${marchOut ? ' March-out ticks show where evenly spaced beats would fall.' : ''}`
      : quality?.issue && quality.level !== 'GOOD'
        ? quality.issue
        : L.cue;

  const btn = (active: boolean) =>
    `px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
      active
        ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
        : isDarkMode
          ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
          : 'bg-slate-100 border-slate-300 text-slate-600 hover:text-slate-900'
    }`;

  const iconBtn = (active: boolean, activeCls = 'bg-sky-500/15 border-sky-500/60 text-sky-300') =>
    `flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
      active
        ? activeCls
        : isDarkMode
          ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
          : 'bg-slate-100 border-slate-300 text-slate-600 hover:text-slate-900'
    }`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Live Heartbeat Trace' : 'Lead-I Biopotential Oscilloscope'}
      subtitle={plain ? `Your heart’s electrical signal · ${sourceLabel}` : `Calibrated ECG · ${sourceLabel}`}
      icon={<Activity className="w-4 h-4 text-emerald-400" />}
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
        <div className="flex items-center gap-2">
          <span
            className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono"
            style={{ color: qStyle.color }}
            title={quality?.issue ?? 'Signal quality'}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: qStyle.color }} />
            {qStyle.label}
          </span>
          <HeaderStatusReadout value={hr ? Math.round(hr) : '--'} unit={plain ? 'beats/min' : 'BPM'} accentColor="#10b981" />
        </div>
      }
      audioOverride={{
        active: clickOn,
        onToggle: toggleClick,
        onStop: silenceClick,
        onPreempt: silenceClick,
        reportInRail: clickOn,
        buttonLabel: clickOn ? (plain ? 'Mute Beat Click' : 'Mute QRS Click') : plain ? 'Beat Click' : 'QRS Click',
        profileLabel: plain ? 'Heartbeat Click' : 'QRS Beat Click',
        tuningSummary: plain ? 'A soft tick on each heartbeat' : 'Soft 660 Hz tick on each detected R peak'
      }}
      coachingPrefix={isFrozen ? (plain ? 'Paused' : 'Frozen Inspection') : plain ? 'Live Heartbeat' : 'Lead-I Trace'}
      coachingAccentColor="#10b981"
      coachingCue={coachingCue}
      howToUse={plain ? undefined : {
        summary: 'Calibrated single-lead ECG with automatic beat analysis, freeze-and-measure calipers and rhythm-strip export.',
        target: 'Signal quality: Good',
        steps: [
          'Moisten the H10 electrodes and sit still until the quality badge reads Good.',
          'Read heart rate, R–R, QRS, PR and QTc from the averaged beat below the strip.',
          'Press Freeze to scroll back up to 30 s, then tap or drag calipers to measure any interval.',
          'Export a PNG rhythm strip or a CSV of raw and filtered samples.'
        ],
        tips: ['Monitor filter removes breathing drift; Diagnostic keeps ST/T shape but wanders more.', 'Single-lead straps are for rhythm/HRV research, not diagnosis.'],
        sensorNote: 'Polar H10 PMD (130 Hz) or the built-in simulator'
      }}
    >
      <div className="flex flex-col gap-3.5">
        {/* Toolbar row 1: scale + filter + sweep */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Gain">
            {([5, 10, 20] as GainMmPerMv[]).map(opt => (
              <button key={opt} type="button" onClick={() => setGain(opt)} className={btn(gain === opt)} title={plain ? 'How tall the trace is drawn' : `${opt} mm/mV`}>
                {plain ? (opt === 5 ? 'Small' : opt === 10 ? 'Normal' : 'Big') : `${opt} mm/mV`}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter">
            {(['MONITOR', 'DIAGNOSTIC', 'RAW'] as EcgFilterMode[]).map(m => (
              <button
                key={m}
                type="button"
                onClick={() => setFilterMode(m)}
                className={btn(filterMode === m)}
                title={plain ? (m === 'MONITOR' ? 'Steady line, best for watching' : m === 'DIAGNOSTIC' ? 'Keeps more detail, wanders more' : 'No cleaning at all') : m === 'MONITOR' ? '0.5–40 Hz' : m === 'DIAGNOSTIC' ? '0.05–40 Hz' : 'Unfiltered'}
              >
                {plain ? (m === 'MONITOR' ? 'Smooth' : m === 'DIAGNOSTIC' ? 'Detailed' : 'Raw') : m === 'MONITOR' ? 'Monitor' : m === 'DIAGNOSTIC' ? 'Diagnostic' : 'Raw'}
              </button>
            ))}
            <select
              value={notch}
              onChange={e => setNotch(Number(e.target.value) as NotchHz)}
              aria-label="Mains notch filter"
              className={`px-1.5 py-1 rounded text-[11px] font-mono border ${
                isDarkMode ? 'bg-slate-900 border-slate-800 text-slate-300' : 'bg-slate-100 border-slate-300 text-slate-700'
              }`}
            >
              <option value={0}>{plain ? 'Hum filter off' : 'Notch off'}</option>
              <option value={50}>{plain ? 'Hum filter (Europe)' : '50 Hz notch'}</option>
              <option value={60}>{plain ? 'Hum filter (US)' : '60 Hz notch'}</option>
            </select>
          </div>
        </div>

        {/* Toolbar row 2: sweep, freeze, tools, audio, export */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {!isFrozen && (
              <>
                <button type="button" onClick={() => setSweepMode('ERASE')} className={btn(sweepMode === 'ERASE')} title={plain ? 'Trace stays put while a bar redraws it' : 'Static trace with a moving erase bar'}>
                  {plain ? 'Still' : 'Still Sweep'}
                </button>
                <button type="button" onClick={() => setSweepMode('SCROLL')} className={btn(sweepMode === 'SCROLL')} title={plain ? 'The line scrolls right to left' : 'Whole strip scrolls right to left'}>
                  Scroll
                </button>
              </>
            )}
            {isFrozen && (
              <>
                <button type="button" onClick={() => setSnap(s => !s)} className={iconBtn(snap)} aria-pressed={snap} title={plain ? 'Snap the ruler to each heartbeat spike' : 'Snap calipers to R peaks'}>
                  <Magnet size={11} /> {plain ? 'Snap to beats' : 'Snap R'}
                </button>
                <button type="button" onClick={() => setMarchOut(m => !m)} className={iconBtn(marchOut)} aria-pressed={marchOut} title={plain ? 'Repeat the measured gap along the trace' : 'Repeat the caliper interval across the strip'}>
                  <Ruler size={11} /> {plain ? 'Repeat gap' : 'March-Out'}
                </button>
                {(caliperA || caliperB) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCaliperA(null);
                      setCaliperB(null);
                    }}
                    className={iconBtn(false)}
                  >
                    <RotateCcw size={11} /> Clear
                  </button>
                )}
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleClick}
              className={iconBtn(clickOn, 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300')}
              aria-pressed={clickOn}
              title={clickOn ? (plain ? 'Mute the beat click' : 'Mute the QRS click') : 'Play a soft click on each beat'}
            >
              {clickOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
              {clickOn ? 'Click On' : 'Muted'}
            </button>
            <button type="button" onClick={exportPng} className={iconBtn(false)} title={plain ? 'Save a picture of the trace' : 'Download the visible 4 s strip as PNG'}>
              <Download size={11} /> {plain ? 'Picture' : 'PNG'}
            </button>
            <button type="button" onClick={exportCsv} className={iconBtn(false)} title={plain ? 'Save the last 30 seconds as a spreadsheet' : 'Download up to 30 s of raw + filtered samples'}>
              <FileSpreadsheet size={11} /> {plain ? 'Spreadsheet' : 'CSV'}
            </button>
            <button
              type="button"
              onClick={toggleFreeze}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                isFrozen
                  ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-emerald-500/60'
                    : 'bg-slate-100 border-slate-300 text-slate-800'
              }`}
            >
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              {isFrozen ? (plain ? 'Back to live' : 'Resume Live') : plain ? 'Pause & Measure' : 'Freeze & Calipers'}
            </button>
          </div>
        </div>

        {/* Calibrated strip */}
        <div
          ref={stageWrapRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`w-full h-56 rounded-xl border overflow-hidden ${
            isFrozen ? 'cursor-crosshair border-amber-500/50 touch-none' : isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
          }`}
          title={isFrozen ? (plain ? 'Tap two points to measure the time between them' : 'Tap two points to measure; drag a caliper to adjust') : undefined}
        >
          <CanvasStage
            mode={isFrozen ? 'ondemand' : 'continuous'}
            redrawKey={`${isFrozen}-${gain}-${viewEndT}-${caliperA?.t}-${caliperB?.t}-${marchOut}-${isDarkMode}`}
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Calibrated clinical ECG trace"
          />
        </div>

        {isFrozen && frozenRange && (
          <div className="flex flex-col gap-1.5">
            <div
              ref={overviewWrapRef}
              className={`w-full h-9 rounded-md border overflow-hidden cursor-pointer touch-none ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}
              onPointerDown={e => {
                overviewDragRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                seekOverview(e.clientX);
              }}
              onPointerMove={e => overviewDragRef.current && seekOverview(e.clientX)}
              onPointerUp={e => {
                overviewDragRef.current = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
              }}
              title={plain ? 'Tap or drag to go back in time' : 'Tap or drag to scroll back through the frozen strip'}
            >
              <CanvasStage
                mode="ondemand"
                redrawKey={`${viewEndT}-${isDarkMode}-${frozen?.t.length}`}
                onDraw={handleDrawOverview}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel="Frozen strip overview"
              />
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono text-amber-400">
              <Crosshair size={13} />
              <span className="flex-1">
                {plain
                  ? !caliperA
                    ? 'Tap the trace to place your first point. Drag the bar above to go back in time.'
                    : !caliperB
                      ? 'Tap a second point.'
                      : 'Drag either point to adjust. Tap elsewhere to start over.'
                  : !caliperA
                  ? 'Tap the strip to place M1. Drag the bar above to scroll back.'
                  : !caliperB
                    ? 'Tap a second point for M2.'
                    : 'Drag M1 or M2 to adjust. Tap elsewhere to start over.'}
              </span>
              <span className="text-slate-500">
                −{((frozenRange.last - viewEndT) / 1000).toFixed(1)} s / {((frozenRange.last - frozenRange.first) / 1000).toFixed(0)} s
              </span>
            </div>
          </div>
        )}

        {/* Caliper readouts (frozen) */}
        {isFrozen && (
          <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
            <MetricReadout label={plain ? 'Time Between' : 'Caliper Δt'} value={dtMs !== null ? Math.round(dtMs) : '--'} unit="ms" sublabel={plain ? 'your two points' : 'M2 − M1'} accentColor="#38bdf8" isDarkMode={isDarkMode} />
            <MetricReadout
              label={plain ? 'Height Difference' : 'Caliper ΔV'}
              value={dvMv !== null ? `${dvMv >= 0 ? '+' : ''}${dvMv.toFixed(2)}` : '--'}
              unit="mV"
              sublabel={plain ? 'between your two points' : filterLabel}
              accentColor="#fbbf24"
              isDarkMode={isDarkMode}
            />
            <MetricReadout label={plain ? 'As a Heart Rate' : 'Rate Equivalent'} value={caliperRate ?? '--'} unit={plain ? 'beats/min' : 'BPM'} sublabel={plain ? 'if beats were this far apart' : '60 000 / Δt'} isDarkMode={isDarkMode} />
          </div>
        )}

        {/* Beat analysis + averaged beat */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-3 grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
            <MetricReadout label={L.hr} value={fmt(hr)} unit={plain ? 'beats/min' : 'BPM'} sublabel={plain ? 'beats a minute' : analysis?.hrBpm ? 'from detected R peaks' : 'strap HR'} accentColor="#34d399" isDarkMode={isDarkMode} />
            <MetricReadout label={L.rr} value={fmt(analysis?.rrMs)} unit="ms" sublabel={plain ? 'time between beats' : 'median of 10 beats'} isDarkMode={isDarkMode} />
            <MetricReadout label={L.qrs} value={fmt(analysis?.qrsMs)} unit="ms" sublabel={L.qrsHint} accentColor="#38bdf8" isDarkMode={isDarkMode} />
            <MetricReadout label={L.pr} value={fmt(analysis?.prMs)} unit="ms" sublabel={analysis?.template && analysis.prMs === null ? (plain ? 'not clear yet' : 'P wave not resolved') : L.prHint} accentColor="#a78bfa" isDarkMode={isDarkMode} />
            <MetricReadout
              label={L.qtc}
              value={fmt(analysis?.qtcBazett)}
              unit="ms"
              sublabel={plain ? L.qtcHint : analysis?.qtcFridericia ? `Fridericia ${Math.round(analysis.qtcFridericia)} · QT ${fmt(analysis.qtMs)}` : L.qtcHint}
              accentColor="#fb7185"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={L.quality}
              value={qStyle.label}
              sublabel={
                plain
                  ? quality && quality.level !== 'NO_SIGNAL'
                    ? quality.dropouts ? `${quality.dropouts} short gaps` : 'how clean the line is'
                    : 'No heartbeat signal yet'
                  : quality && quality.level !== 'NO_SIGNAL'
                  ? `${quality.fsMeasured.toFixed(0)} Hz · noise ${(quality.noiseMv * 1000).toFixed(0)} µV${quality.dropouts ? ` · ${quality.dropouts} gaps` : ''}`
                  : quality?.issue ?? 'No ECG stream'
              }
              tooltip={quality?.issue ?? undefined}
              accentColor={qStyle.color}
              isDarkMode={isDarkMode}
            />
          </div>
          <div className="lg:col-span-2 flex flex-col gap-1">
            <div className="text-[11px] font-medium text-slate-400 tracking-wide">{L.templateTitle}</div>
            <div className={`w-full h-44 lg:h-full min-h-[11rem] rounded-lg border overflow-hidden ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
              <CanvasStage
                mode="ondemand"
                redrawKey={`${analysis?.template?.values.length}-${analysis?.template?.nBeats}-${analysis?.qtMs}-${analysis?.qrsMs}-${gain}-${isDarkMode}-${globalLens}`}
                onDraw={handleDrawTemplate}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel="Median beat template with P, QRS and T markers"
              />
            </div>
          </div>
        </div>

        {diagnostics && (
          <div className="space-y-2">
            <QtviReadoutStrip metrics={diagnostics} />
            <div
              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded border text-xs font-mono tabular-nums ${
                isDarkMode ? 'bg-slate-950/50 border-slate-800/80 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <span className="text-[10px] uppercase text-slate-500">
                Single-Lead QRS Upward/Downward Slope-Range EDR
              </span>
              <span className="font-semibold text-cyan-400">
                {diagnostics.porgesBohrerRsa?.slopeRangeEdrBpm && diagnostics.porgesBohrerRsa.slopeRangeEdrBpm > 0
                  ? `${diagnostics.porgesBohrerRsa.slopeRangeEdrBpm.toFixed(1)} breaths/min`
                  : 'Buffering QRS slope envelope…'}
              </span>
            </div>
          </div>
        )}

        <DualLensPanel
          laymanTitle="A Live Picture of Each Heartbeat's Electrical Spark"
          laymanBody="Every heartbeat starts with a tiny electrical signal. This strip draws it on the same kind of graph paper doctors use, so sizes and times are true. The app also lines up your last ten beats to show your typical beat and how long each part takes. A chest strap sees one angle only, so treat it as a wellness view, not a diagnosis."
          laymanTakeaway="Green badge = clean signal. Your typical beat shape should look steady from minute to minute."
          classicalTitle="Calibrated Single-Lead Surface ECG"
          classicalBody="Square 1 mm boxes at 25 mm/s (40 ms) and 5/10/20 mm/mV, baseline on a major line, 1 mV calibration pulse. Monitor mode uses 0.5–40 Hz biquad filtering plus an optional mains notch; Diagnostic mode keeps 0.05 Hz for ST/T fidelity. R peaks come from a Pan-Tompkins-style detector; PR, QRS and QT are measured on a 10-beat median template (tangent-method T end) with Bazett and Fridericia correction. Single-lead straps are for rhythm/HRV research and are not diagnostic 12-lead ECGs."
          classicalFormula="QTcB = QT / √RR  |  QTcF = QT / ∛RR  |  1 small box = 40 ms × (1/gain) mV"
          frontierTitle="Cardiac Electric Dipole & Tissue Matrix"
          frontierBody="Each ventricular depolarization generates the body's strongest rhythmic electric dipole (~1–2 mV at the chest surface), conducted through hydrated collagen networks. The averaged beat is a stable fingerprint of that dipole; shifts in its repolarization window track autonomic state more slowly and smoothly than beat-to-beat rate."
          frontierCitation="Oschman & Oschman (2015) — The Living Matrix Dipole"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
