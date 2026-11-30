import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Headphones, VolumeX } from 'lucide-react';
import {
  CarrierWaveMetrics,
  HemodynamicMetrics,
  HvmbMetrics,
  SeismicMetrics
} from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { SensoryCueControls } from '../shared/SensoryCueControls';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

interface BioinfoCarrierModuleProps {
  id: string;
  index: number;
  hvmb: HvmbMetrics;
  carrier: CarrierWaveMetrics;
  seismic: SeismicMetrics;
  hemo: HemodynamicMetrics;
  bpm: number;
  coherenceScore: number;
  /** Timestamp of the most recent detected R-peak (same clock across beats). */
  lastBeatTime?: number;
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

type ChannelId = 'ecg' | 'torsion' | 'scg' | 'ppg';
type Provenance = 'MEASURED' | 'TIMING' | 'MODEL' | 'NO_SIGNAL';

interface ChannelSpec {
  id: ChannelId;
  short: string;
  intuitive: string;
  color: string;
  /** Event that marks this channel within one beat (relative to the R-peak). */
  event: string;
}

// Physiological order within a beat: electrical → mechanical → acoustic → vascular
const CHANNELS: ChannelSpec[] = [
  { id: 'ecg', short: 'ECG', intuitive: 'Electrical spark', color: '#06b6d4', event: 'R-peak' },
  { id: 'scg', short: 'SCG', intuitive: 'Chest thump', color: '#10b981', event: 'Valve opening (PEP)' },
  { id: 'torsion', short: 'TORSION', intuitive: 'Heart twist', color: '#f59e0b', event: 'Peak twist (model)' },
  { id: 'ppg', short: 'PPG', intuitive: 'Pulse at fingertip', color: '#ec4899', event: 'Pulse arrival (PAT)' }
];

const ALL_ON: Record<ChannelId, boolean> = { ecg: true, torsion: true, scg: true, ppg: true };

/** One detected beat with the per-beat timing values available at that moment. */
interface BeatRecord {
  at: number;          // performance.now() when the beat arrived (drives the scope)
  rr: number | null;   // ms since previous beat (source clock)
  pep: number | null;  // R → aortic valve opening, from SCG
  lvet: number | null; // Left ventricular ejection time (SCG/Weissler model)
  pat: number | null;  // R → PPG foot
  qt: number | null;   // R → T end
  qrs: number | null;
  twist: number;       // modelled apical twist (deg)
}

const SCOPE_WINDOW_MS = 6000;
const MAX_BEATS = 24;
const MIN_BEATS_FOR_STATS = 4;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / (xs.length - 1));
};

/** Event latency (ms after R) of a channel on one beat, or null if that channel had no value. */
const lagOf = (ch: ChannelId, b: BeatRecord): number | null => {
  switch (ch) {
    case 'ecg': return 0;
    case 'scg': return b.pep;
    case 'ppg': return b.pat;
    case 'torsion':
      if (b.pep != null && b.lvet != null) return b.pep + b.lvet * 0.78; // SCG-anchored late-systolic twist
      return b.qt != null ? b.qt * 0.9 : null; // ECG QT fallback model
  }
};

export const BioinfoCarrierModule: React.FC<BioinfoCarrierModuleProps> = ({
  id,
  index,
  hvmb,
  carrier,
  seismic,
  hemo,
  bpm,
  lastBeatTime = 0,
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

  const [enabled, setEnabled] = useState<Record<ChannelId, boolean>>(ALL_ON);
  const [audioOn, setAudioOn] = useState(false);
  const [beats, setBeats] = useState<BeatRecord[]>([]);
  const [nowTick, setNowTick] = useState(() => performance.now());

  // ---------- Signal liveness / provenance ----------
  const scgLive = (seismic.zAxisBuffer?.length || 0) >= 32 && (seismic.valveCrispness || 0) > 0;
  const ppgLive = hemo.cameraState === 'MEASURING' && (hemo.ppgBuffer?.length || 0) >= 30 && hemo.ppgSignalQuality > 0;
  const lastBeatAt = beats.length ? beats[beats.length - 1].at : 0;
  const beatsLive = lastBeatAt > 0 && nowTick - lastBeatAt < 4000;

  // Slow 1 s tick only for liveness checks (no visible fast churn)
  useEffect(() => {
    if (!isPowered) return;
    const t = window.setInterval(() => setNowTick(performance.now()), 1000);
    return () => window.clearInterval(t);
  }, [isPowered]);

  // ---------- Beat ledger (one entry per real R-peak) ----------
  const liveRef = useRef({ hvmb, hemo, scgLive, ppgLive });
  liveRef.current = { hvmb, hemo, scgLive, ppgLive };
  const prevBeatSrcRef = useRef(0);

  useEffect(() => {
    if (!isPowered || !lastBeatTime || lastBeatTime === prevBeatSrcRef.current) return;
    const prevSrc = prevBeatSrcRef.current;
    prevBeatSrcRef.current = lastBeatTime;
    const { hvmb: h, hemo: hm, scgLive: sOk, ppgLive: pOk } = liveRef.current;
    const rawRr = prevSrc > 0 ? lastBeatTime - prevSrc : null;
    const rec: BeatRecord = {
      at: performance.now(),
      rr: rawRr != null && rawRr > 250 && rawRr < 2500 ? rawRr : null,
      pep: sOk && hm.pepMs > 0 ? hm.pepMs : (h.mechanicalSource === 'SCG_LIVE' && h.pepMs ? h.pepMs : null),
      lvet: sOk && h.lvetMs ? h.lvetMs : null,
      pat: pOk && hm.patMs > 0 ? hm.patMs : null,
      qt: h.rawQtMs > 0 ? h.rawQtMs : null,
      qrs: h.qrsDuration > 0 ? h.qrsDuration : null,
      twist: Math.max(0, h.apicalTwistDeg || 0)
    };
    setBeats(prev => {
      const next = [...prev, rec];
      return next.length > MAX_BEATS ? next.slice(next.length - MAX_BEATS) : next;
    });
  }, [lastBeatTime, isPowered]);

  // ---------- Per-channel quality (no synthetic fallbacks) ----------
  const channelState = useMemo<Record<ChannelId, { quality: number; prov: Provenance }>>(() => {
    const ecg: { quality: number; prov: Provenance } =
      carrier.status !== 'BUFFERING' && carrier.integrity_score > 0
        ? { quality: clamp(Math.round(carrier.integrity_score), 0, 100), prov: 'MEASURED' }
        : beatsLive
          ? { quality: 50, prov: 'TIMING' }
          : { quality: 0, prov: 'NO_SIGNAL' };
    const scg: { quality: number; prov: Provenance } = scgLive
      ? { quality: clamp(Math.round(seismic.valveCrispness * 1.1), 0, 100), prov: 'MEASURED' }
      : { quality: 0, prov: 'NO_SIGNAL' };
    const ppg: { quality: number; prov: Provenance } = ppgLive
      ? { quality: clamp(Math.round(hemo.ppgSignalQuality), 0, 100), prov: 'MEASURED' }
      : { quality: 0, prov: 'NO_SIGNAL' };
    const torsion: { quality: number; prov: Provenance } = beatsLive
      ? {
          quality: clamp(Math.round(hvmb.scalarCancellationIndex * 0.6 + Math.min(100, hvmb.apicalTwistDeg * 4.5) * 0.4), 0, 100),
          prov: 'MODEL'
        }
      : { quality: 0, prov: 'NO_SIGNAL' };
    return { ecg, scg, ppg, torsion };
  }, [carrier.status, carrier.integrity_score, beatsLive, scgLive, ppgLive, seismic.valveCrispness, hemo.ppgSignalQuality, hvmb]);

  const activeIds = CHANNELS.map(c => c.id).filter(k => enabled[k]);
  // Composite only averages real sensor channels; the torsion model never inflates it.
  const measuredActive = activeIds.filter(k => channelState[k].prov === 'MEASURED' || channelState[k].prov === 'TIMING');
  const compositeQuality = measuredActive.length
    ? Math.round(mean(measuredActive.map(k => channelState[k].quality)))
    : 0;
  const liveCount = activeIds.filter(k => channelState[k].prov !== 'NO_SIGNAL').length;

  // Frontier-only heuristic index (kept for continuity with the original hypothesis framing; not a measured SNR)
  const heuristicIndexDb = useMemo(() => {
    const p = Math.max(1, compositeQuality) / 100;
    const noise = Math.max(0.04, 1 - p * 0.94);
    return +(10 * Math.log10((p * p) / (noise * noise))).toFixed(1);
  }, [compositeQuality]);

  // ---------- Timing statistics ----------
  const timing = useMemo(() => {
    const series = (ch: ChannelId) => beats.map(b => lagOf(ch, b)).filter((v): v is number => v != null);
    const pep = series('scg');
    const pat = series('ppg');
    const qtS = beats.map(b => b.qt).filter((v): v is number => v != null);
    const qrsS = beats.map(b => b.qrs).filter((v): v is number => v != null);
    const rrS = beats.map(b => b.rr).filter((v): v is number => v != null);
    return {
      pep: pep.length ? { m: mean(pep), s: sd(pep) } : null,
      pat: pat.length ? { m: mean(pat), s: sd(pat) } : null,
      qt: qtS.length ? { m: mean(qtS), s: sd(qtS) } : null,
      qrs: qrsS.length ? { m: mean(qrsS), s: sd(qrsS) } : null,
      rr: rrS.length ? { m: mean(rrS), s: sd(rrS) } : null
    };
  }, [beats]);

  // Pairwise timing-stability matrix: how steady the lag between two channels is beat to beat
  const matrix = useMemo(() => {
    return CHANNELS.map(rowCh =>
      CHANNELS.map(colCh => {
        if (rowCh.id === colCh.id) return { kind: 'diag' as const };
        if (!enabled[rowCh.id] || !enabled[colCh.id]) return { kind: 'off' as const };
        const diffs: number[] = [];
        beats.forEach(b => {
          const a = lagOf(rowCh.id, b);
          const c = lagOf(colCh.id, b);
          if (a != null && c != null) diffs.push(c - a);
        });
        const dead = channelState[rowCh.id].prov === 'NO_SIGNAL' || channelState[colCh.id].prov === 'NO_SIGNAL';
        if (dead || diffs.length < MIN_BEATS_FOR_STATS) return { kind: 'na' as const };
        const jitter = sd(diffs);
        return {
          kind: 'val' as const,
          lagMs: Math.round(mean(diffs)),
          jitterMs: Math.round(jitter),
          stability: Math.round(100 * Math.exp(-jitter / 20)),
          model: rowCh.id === 'torsion' || colCh.id === 'torsion'
        };
      })
    );
  }, [beats, enabled, channelState]);

  // Weakest link among enabled real channels
  const weakest = useMemo(() => {
    const candidates = activeIds.filter(k => channelState[k].prov !== 'MODEL');
    if (!candidates.length) return null;
    const dead = candidates.find(k => channelState[k].prov === 'NO_SIGNAL');
    if (dead) return { id: dead, reason: 'no signal' };
    const worst = [...candidates].sort((a, b) => channelState[a].quality - channelState[b].quality)[0];
    return { id: worst, reason: `${channelState[worst].quality}% ${isIntuitive ? 'clear' : 'quality'}` };
  }, [activeIds.join(','), channelState, isIntuitive]);

  // ---------- Carrier audio: off by default, slow-changing, 1-click mute ----------
  const smoothedBeatHzRef = useRef(9);
  const compositeQualityRef = useRef(compositeQuality);
  compositeQualityRef.current = compositeQuality;

  useEffect(() => {
    if (!audioOn || !isPowered) return;
    const step = () => {
      const target = 10.2 - (compositeQualityRef.current / 100) * 3.5; // 10.2 → 6.7 Hz as quality rises
      smoothedBeatHzRef.current += (target - smoothedBeatHzRef.current) * 0.15;
      const q = Math.round(smoothedBeatHzRef.current * 10) / 10;
      sensoryCueEngine.startOrUpdateBinaural('bioinfo-carrier', 128, q);
    };
    step();
    const t = window.setInterval(step, 2000);
    return () => window.clearInterval(t);
  }, [audioOn, isPowered]);

  // If something else turns the shared binaural bed off, reflect it here
  useEffect(
    () =>
      sensoryCueEngine.subscribe(cfg => {
        if (!cfg.binauralEnabled) setAudioOn(false);
      }),
    []
  );

  useEffect(() => {
    if (!isPowered && audioOn) {
      sensoryCueEngine.stopBinaural('bioinfo-carrier');
      setAudioOn(false);
    }
  }, [isPowered]);

  useEffect(() => () => sensoryCueEngine.stopBinaural('bioinfo-carrier'), []);

  const toggleAudio = () => {
    if (audioOn) {
      sensoryCueEngine.stopBinaural('bioinfo-carrier');
      setAudioOn(false);
    } else {
      smoothedBeatHzRef.current = 10.2 - (compositeQuality / 100) * 3.5;
      setAudioOn(true);
    }
  };

  // ---------- Scope drawing ----------
  const scaleRef = useRef<Record<string, { lo: number; hi: number }>>({});
  const drawRef = useRef({
    enabled,
    channelState,
    beats,
    scgBuf: seismic.zAxisBuffer || [],
    ppgBuf: hemo.ppgBuffer || [],
    isDarkMode,
    isIntuitive
  });
  drawRef.current = {
    enabled,
    channelState,
    beats,
    scgBuf: seismic.zAxisBuffer || [],
    ppgBuf: hemo.ppgBuffer || [],
    isDarkMode,
    isIntuitive
  };

  const smoothScale = (key: string, buf: number[]) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of buf) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const prev = scaleRef.current[key];
    if (!prev || !Number.isFinite(prev.lo)) {
      scaleRef.current[key] = { lo, hi };
    } else {
      // Slow auto-gain so amplitude never jumps
      prev.lo += (lo - prev.lo) * 0.04;
      prev.hi += (hi - prev.hi) * 0.04;
    }
    return scaleRef.current[key];
  };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { enabled: en, channelState: cs, beats: bs, scgBuf, ppgBuf, isDarkMode: dark, isIntuitive: intuitive } = drawRef.current;
    ctx.clearRect(0, 0, width, height);
    const now = performance.now();
    const laneH = height / CHANNELS.length;
    const gridCol = dark ? 'rgba(148,163,184,0.10)' : 'rgba(15,23,42,0.07)';
    const dimText = dark ? '#64748b' : '#94a3b8';

    // Graticule: one vertical line per second of the time-based lanes
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    for (let s = 0; s <= SCOPE_WINDOW_MS / 1000; s++) {
      const x = width - (s * 1000 / SCOPE_WINDOW_MS) * width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    const timeToX = (t: number) => width - ((now - t) / SCOPE_WINDOW_MS) * width;
    const visibleBeats = bs.filter(b => now - b.at < SCOPE_WINDOW_MS + 1500);

    CHANNELS.forEach((ch, idx) => {
      const top = idx * laneH;
      const mid = top + laneH * 0.58;
      const amp = laneH * 0.34;
      const state = cs[ch.id];

      // lane separator
      ctx.strokeStyle = gridCol;
      ctx.beginPath();
      ctx.moveTo(0, top + laneH);
      ctx.lineTo(width, top + laneH);
      ctx.stroke();

      const label = intuitive ? ch.intuitive : ch.short;
      const provText =
        state.prov === 'MEASURED' ? (intuitive ? 'real reading' : 'measured')
          : state.prov === 'TIMING' ? (intuitive ? 'real timing · drawn shape' : 'beat timing · shape schematic')
            : state.prov === 'MODEL' ? (intuitive ? 'simulated' : 'model')
              : 'no signal';

      if (!en[ch.id]) {
        ctx.fillStyle = dimText;
        ctx.font = '10px monospace';
        ctx.fillText(`${label} · hidden`, 10, top + 13);
        return;
      }

      if (state.prov === 'NO_SIGNAL') {
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle = dimText;
        ctx.beginPath();
        ctx.moveTo(0, mid);
        ctx.lineTo(width, mid);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = dimText;
        ctx.font = '10px monospace';
        ctx.fillText(`${label} · no signal`, 10, top + 13);
        return;
      }

      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = state.prov === 'MODEL' ? 0.7 : 1;
      if (state.prov === 'MODEL') ctx.setLineDash([6, 4]);
      ctx.beginPath();

      if (ch.id === 'ecg' || ch.id === 'torsion') {
        // Time-locked lanes: drawn at real R-peak arrival times, constant scroll speed
        for (let x = 0; x <= width; x += 2) {
          const t = now - ((width - x) / width) * SCOPE_WINDOW_MS;
          let y = 0;
          // most recent beat at or before t
          let beat: BeatRecord | null = null;
          for (let i = visibleBeats.length - 1; i >= 0; i--) {
            if (visibleBeats[i].at <= t) { beat = visibleBeats[i]; break; }
          }
          if (beat) {
            const dt = t - beat.at;
            if (ch.id === 'ecg') {
              const qrsW = clamp(beat.qrs ?? 95, 60, 160);
              const qt = clamp(beat.qt ?? 380, 250, 520);
              const r = Math.exp(-Math.pow(dt - qrsW * 0.4, 2) / (2 * Math.pow(qrsW * 0.14, 2)));
              const tw = 0.28 * Math.exp(-Math.pow(dt - qt * 0.78, 2) / (2 * Math.pow(qt * 0.1, 2)));
              y = r + tw;
            } else {
              const qt = clamp(beat.qt ?? 380, 250, 520);
              const pep = beat.pep ?? 90;
              const peak =
                beat.pep != null && beat.lvet != null
                  ? clamp(beat.pep + beat.lvet * 0.78, pep + 120, 480)
                  : qt * 0.9;
              const tw = clamp(beat.twist / 22, 0.25, 1);
              if (dt > pep && dt <= peak) y = tw * Math.sin(((dt - pep) / Math.max(40, peak - pep)) * Math.PI / 2);
              else if (dt > peak) y = tw * Math.exp(-(dt - peak) / 110);
            }
          }
          const py = mid - y * amp;
          if (x === 0) ctx.moveTo(x, py);
          else ctx.lineTo(x, py);
        }
      } else {
        // Raw sensor buffers: latest samples across the lane, slow auto-gain
        const buf = ch.id === 'scg' ? scgBuf : ppgBuf;
        const n = buf.length;
        const sc = smoothScale(ch.id, buf);
        const span = Math.max(1e-6, sc.hi - sc.lo);
        const invert = ch.id === 'ppg' ? -1 : 1; // camera red channel dips on systole
        for (let i = 0; i < n; i++) {
          const x = (i / Math.max(1, n - 1)) * width;
          const norm = clamp(((buf[i] - sc.lo) / span) * 2 - 1, -1.2, 1.2) * invert;
          const py = mid - norm * amp * 0.8;
          if (i === 0) ctx.moveTo(x, py);
          else ctx.lineTo(x, py);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      ctx.fillStyle = ch.color;
      ctx.font = '10px monospace';
      ctx.fillText(`${label} · ${state.quality}%`, 10, top + 13);
      ctx.fillStyle = dimText;
      ctx.textAlign = 'right';
      ctx.fillText(
        ch.id === 'scg' || ch.id === 'ppg'
          ? intuitive ? provText : `${provText} · last ${(ch.id === 'scg' ? scgBuf : ppgBuf).length} samples`
          : `${provText} · ${SCOPE_WINDOW_MS / 1000}s`,
        width - 10,
        top + 13
      );
      ctx.textAlign = 'left';
    });
  };

  // ---------- Timeline geometry ----------
  const tlEnd = Math.max(450, (timing.qt?.m ?? 0) + 60, (timing.pat?.m ?? 0) + 60);
  const pct = (ms: number) => `${clamp((ms / tlEnd) * 100, 0, 100)}%`;
  const timelineMarks: { key: string; label: string; intuitive: string; ms: number; spread: number; color: string }[] = [];
  timelineMarks.push({ key: 'r', label: 'R', intuitive: 'Spark', ms: 0, spread: 0, color: '#06b6d4' });
  if (timing.qrs) timelineMarks.push({ key: 'qrs', label: 'QRS end', intuitive: 'Spark done', ms: timing.qrs.m, spread: timing.qrs.s, color: '#22d3ee' });
  if (timing.pep && enabled.scg) timelineMarks.push({ key: 'pep', label: 'Valve opens (PEP)', intuitive: 'Valve opens', ms: timing.pep.m, spread: timing.pep.s, color: '#10b981' });
  if (timing.pat && enabled.ppg) timelineMarks.push({ key: 'pat', label: 'Pulse arrives (PAT)', intuitive: 'Pulse reaches finger', ms: timing.pat.m, spread: timing.pat.s, color: '#ec4899' });
  if (timing.qt) timelineMarks.push({ key: 'qt', label: 'T end (QT)', intuitive: 'Reset', ms: timing.qt.m, spread: timing.qt.s, color: '#94a3b8' });

  // ---------- Lens copy ----------
  const headerLabel = isIntuitive ? 'Signal' : 'Carrier';
  const coachingCue = (() => {
    if (liveCount === 0) {
      return isIntuitive
        ? 'Waiting for a heartbeat signal. Connect a heart sensor, or rest your phone on your chest / fingertip on the camera.'
        : 'No live channels. Connect an HRM/ECG source; SCG needs the accelerometer, PPG needs the camera measuring.';
    }
    const weak = weakest ? CHANNELS.find(c => c.id === weakest.id)! : null;
    if (isIntuitive) {
      return `${liveCount} of 4 signals are coming through, overall clarity ${compositeQuality}%.${weak ? ` The weakest one is "${weak.intuitive}" (${weakest!.reason}). Stay still to steady it.` : ''}`;
    }
    if (isFrontier) {
      return `Composite carrier quality ${compositeQuality}% across ${measuredActive.length} measured channel(s); heuristic carrier index ${heuristicIndexDb > 0 ? '+' : ''}${heuristicIndexDb} dB.${weak ? ` Weakest link: ${weak.short} (${weakest!.reason}).` : ''}`;
    }
    return `Composite signal quality ${compositeQuality}% (${measuredActive.length} measured channel(s)).${timing.pep && timing.pat ? ` PEP ${Math.round(timing.pep.m)} ms, PAT ${Math.round(timing.pat.m)} ms, PTT ${Math.round(timing.pat.m - timing.pep.m)} ms.` : ''}${weak ? ` Weakest link: ${weak.short} (${weakest!.reason}).` : ''}`;
  })();

  const provBadge = (p: Provenance) => {
    const map: Record<Provenance, { t: string; c: string }> = {
      MEASURED: { t: isIntuitive ? 'real' : 'measured', c: isDarkMode ? 'text-emerald-300 border-emerald-800/70' : 'text-emerald-700 border-emerald-300' },
      TIMING: { t: isIntuitive ? 'timing' : 'timing only', c: isDarkMode ? 'text-cyan-300 border-cyan-800/70' : 'text-cyan-700 border-cyan-300' },
      MODEL: { t: isIntuitive ? 'simulated' : 'model', c: isDarkMode ? 'text-amber-300 border-amber-800/70' : 'text-amber-700 border-amber-300' },
      NO_SIGNAL: { t: 'no signal', c: isDarkMode ? 'text-slate-500 border-slate-700' : 'text-slate-400 border-slate-300' }
    };
    return <span className={`px-1 rounded border text-[9px] leading-4 ${map[p].c}`}>{map[p].t}</span>;
  };

  const panelCls = isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={isIntuitive ? 'Four Views of One Heartbeat' : '4-Channel Bioinformation Reference Carrier'}
      subtitle={isIntuitive ? 'Spark, chest thump, twist and fingertip pulse, side by side' : 'Burleson & Schwartz (2005) Fig. 2 · ECG · SCG · Torsion · PPG'}
      icon={<Layers className="w-4 h-4 text-cyan-400" />}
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
        <HeaderStatusReadout label={headerLabel} value={liveCount ? compositeQuality : '—'} unit={liveCount ? '%' : ''} accentColor="#22d3ee" />
      }
      haloAccentHex="#06b6d4"
      haloIntensity={compositeQuality / 100}
      coachingPrefix={isIntuitive ? 'Four Signals' : '4-Channel Synthesis'}
      coachingAccentColor="#22d3ee"
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        <SensoryCueControls isDarkMode={isDarkMode} />

        {/* Channel toggles + carrier audio mute */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {CHANNELS.map(ch => {
              const on = enabled[ch.id];
              return (
                <button
                  key={ch.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setEnabled(prev => ({ ...prev, [ch.id]: !prev[ch.id] }))}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                    on
                      ? isDarkMode
                        ? 'bg-slate-800/90 text-slate-100 border-slate-700'
                        : 'bg-white text-slate-900 border-slate-300 shadow-sm'
                      : isDarkMode
                        ? 'bg-slate-900/40 text-slate-500 border-slate-800/70'
                        : 'bg-slate-100 text-slate-400 border-slate-200'
                  }`}
                >
                  <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: on ? ch.color : '#64748b' }} />
                  <span>{isIntuitive ? ch.intuitive : ch.short}</span>
                  {provBadge(channelState[ch.id].prov)}
                </button>
              );
            })}
            {activeIds.length < 4 && (
              <button
                type="button"
                onClick={() => setEnabled(ALL_ON)}
                className={`text-[11px] font-mono px-1.5 ${isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
              >
                Show all 4
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={toggleAudio}
            aria-pressed={audioOn}
            title={audioOn ? (isIntuitive ? 'Turn the sound off' : 'Mute carrier audio') : isIntuitive ? 'Play a soft background sound' : 'Play carrier audio (soft binaural bed)'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-mono whitespace-nowrap ${
              audioOn
                ? isDarkMode
                  ? 'bg-cyan-950/60 text-cyan-200 border-cyan-800'
                  : 'bg-cyan-50 text-cyan-800 border-cyan-300'
                : isDarkMode
                  ? 'bg-slate-900/40 text-slate-400 border-slate-700'
                  : 'bg-white text-slate-600 border-slate-300'
            }`}
          >
            {audioOn ? <Headphones className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            {isIntuitive ? (audioOn ? 'Sound on · mute' : 'Sound off') : audioOn ? 'Carrier audio on · mute' : 'Carrier audio off'}
          </button>
        </div>

        {/* Beat-locked 4-lane scope */}
        <div className={`w-full h-64 rounded-xl border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Four-lane cardiac signal scope: ECG beat timing, SCG and PPG sensor traces, and modelled torsion"
          />
        </div>

        {/* Electromechanical timeline */}
        <div className={`rounded-lg border p-3 ${panelCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-1 mb-3 text-[11px] font-mono text-slate-400">
            <span>{isIntuitive ? 'What happens inside one heartbeat' : 'Electromechanical sequence (ms after R)'}</span>
            <span className="text-slate-500">
              {beats.length} beats{timing.rr ? (isIntuitive ? ` · ${Math.round(timing.rr.m)} ms apart` : ` · RR ${Math.round(timing.rr.m)} ms`) : ''}
            </span>
          </div>
          {timelineMarks.length <= 1 ? (
            <div className="text-[11px] font-mono text-slate-500 py-3">
              {isIntuitive ? 'Waiting for a few heartbeats…' : 'Waiting for beats with QRS/PEP/PAT timing.'}
            </div>
          ) : (
            <div className="relative h-14 mx-2">
              <div className={`absolute left-0 right-0 top-6 h-px ${isDarkMode ? 'bg-slate-700' : 'bg-slate-300'}`} />
              {timelineMarks.map((m, i) => (
                <React.Fragment key={m.key}>
                  {m.spread > 0 && (
                    <div
                      className="absolute top-[18px] h-3 rounded-sm"
                      style={{
                        left: pct(Math.max(0, m.ms - m.spread)),
                        width: `${clamp(((2 * m.spread) / tlEnd) * 100, 0.5, 100)}%`,
                        backgroundColor: m.color,
                        opacity: 0.18,
                        transition: 'left 1.2s ease, width 1.2s ease'
                      }}
                    />
                  )}
                  <div
                    className="absolute top-[19px] w-2.5 h-2.5 -ml-[5px] rounded-full"
                    style={{ left: pct(m.ms), backgroundColor: m.color, transition: 'left 1.2s ease' }}
                  />
                  <div
                    className={`absolute text-[10px] font-mono whitespace-nowrap -translate-x-1/2 ${i % 2 === 0 ? 'top-0' : 'top-9'}`}
                    style={{ left: pct(m.ms), color: m.color, transition: 'left 1.2s ease' }}
                  >
                    {isIntuitive ? m.intuitive : m.label}
                    {!isIntuitive && m.ms > 0 ? ` ${Math.round(m.ms)}` : ''}
                    {!isIntuitive && m.spread > 0 ? `±${Math.round(m.spread)}` : ''}
                  </div>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>

        {/* KPIs + timing-stability matrix */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="grid grid-cols-2 md:grid-cols-1 gap-2.5">
            <MetricReadout
              label={isIntuitive ? 'Signal Clarity' : 'Composite Quality'}
              value={liveCount ? compositeQuality : '—'}
              unit={liveCount ? '%' : ''}
              sublabel={isIntuitive ? `${liveCount} of 4 signals live` : `${liveCount}/4 live · torsion excluded (model)`}
              tooltip={isIntuitive ? 'How clean the real signals are on average. The heart twist is simulated, so it isn’t counted.' : 'Average signal quality of the enabled, measured channels. The torsion lane is a model and is not counted.'}
              provenance="MEASURED"
              accentColor={compositeQuality >= 70 ? '#10b981' : '#06b6d4'}
              isDarkMode={isDarkMode}
            />
            {isFrontier ? (
              <MetricReadout
                label="Carrier Index (heuristic)"
                value={liveCount ? (heuristicIndexDb > 0 ? `+${heuristicIndexDb}` : `${heuristicIndexDb}`) : '—'}
                unit={liveCount ? 'dB' : ''}
                sublabel="Frontier framing · not a measured SNR"
                tooltip="10·log10(C² / (1 − 0.94·C)²) applied to composite quality C. A hypothesis-framing index, not a measured signal-to-noise ratio."
                provenance="EXPLORATORY"
                isDarkMode={isDarkMode}
              />
            ) : (
              <MetricReadout
                label={isIntuitive ? 'Heart → Finger' : 'PTT (PAT − PEP)'}
                value={timing.pep && timing.pat ? Math.round(timing.pat.m - timing.pep.m) : '—'}
                unit={timing.pep && timing.pat ? 'ms' : ''}
                sublabel={timing.pep && timing.pat ? (isIntuitive ? 'travel time of your pulse' : 'pulse transit time') : isIntuitive ? 'needs chest and fingertip signals' : 'needs SCG + PPG'}
                provenance="MEASURED"
                isDarkMode={isDarkMode}
              />
            )}
            <div className={`col-span-2 md:col-span-1 text-[11px] font-mono rounded-md border px-2.5 py-2 ${panelCls} ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              <span className="text-slate-500">{isIntuitive ? 'Weakest signal: ' : 'Weakest link: '}</span>
              {weakest ? (
                <span style={{ color: CHANNELS.find(c => c.id === weakest.id)!.color }}>
                  {isIntuitive ? CHANNELS.find(c => c.id === weakest.id)!.intuitive : CHANNELS.find(c => c.id === weakest.id)!.short} · {weakest.reason}
                </span>
              ) : (
                <span>—</span>
              )}
            </div>
          </div>

          <div className={`md:col-span-2 rounded-lg border p-3 ${panelCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-1 mb-2 text-[11px] font-mono text-slate-400">
              <span>{isIntuitive ? 'How steadily each pair keeps time together' : 'Pairwise timing stability (%) · mean lag (ms)'}</span>
              <span className="text-slate-500">{isIntuitive ? 'higher = steadier' : '100·e^(−σ_lag/20ms)'}</span>
            </div>
            <div className="grid grid-cols-5 gap-1 text-[10px] font-mono tabular-nums text-center min-w-0">
              <div />
              {CHANNELS.map(c => (
                <div key={c.id} className="truncate py-1" style={{ color: enabled[c.id] ? c.color : '#64748b' }}>
                  {isIntuitive ? c.intuitive.split(' ').pop() : c.short}
                </div>
              ))}
              {CHANNELS.map((rowCh, rIdx) => (
                <React.Fragment key={rowCh.id}>
                  <div className="text-left py-1.5 truncate" style={{ color: enabled[rowCh.id] ? rowCh.color : '#64748b' }}>
                    {isIntuitive ? rowCh.intuitive.split(' ').pop() : rowCh.short}
                  </div>
                  {matrix[rIdx].map((cell, cIdx) => {
                    const base = `py-1 rounded border min-h-[2.25rem] flex flex-col items-center justify-center ${
                      isDarkMode ? 'border-slate-800/70 text-slate-100' : 'border-slate-200 text-slate-900'
                    }`;
                    if (cell.kind === 'diag') {
                      return <div key={cIdx} className={base} style={{ backgroundColor: isDarkMode ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }} />;
                    }
                    if (cell.kind === 'off' || cell.kind === 'na') {
                      return (
                        <div key={cIdx} className={`${base} text-slate-500`} title={cell.kind === 'off' ? (isIntuitive ? 'Signal hidden' : 'Channel hidden') : isIntuitive ? 'Not enough heartbeats yet' : 'Not enough beats with both channels'}>
                          {cell.kind === 'off' ? '·' : '—'}
                        </div>
                      );
                    }
                    const op = Math.max(0.06, (cell.stability / 100) * 0.4);
                    return (
                      <div
                        key={cIdx}
                        className={base}
                        title={isIntuitive ? `${Math.abs(cell.lagMs)} ms apart, wobbles by about ${cell.jitterMs} ms${cell.model ? ' (uses the simulated twist)' : ''}` : `lag ${cell.lagMs} ms, jitter ±${cell.jitterMs} ms${cell.model ? ' (includes torsion model)' : ''}`}
                        style={{ backgroundColor: `rgba(6, 182, 212, ${op.toFixed(2)})`, transition: 'background-color 1.2s ease' }}
                      >
                        <span>{cell.stability}{cell.model ? '*' : ''}</span>
                        <span className="text-[9px] text-slate-400">{cell.lagMs > 0 ? '+' : ''}{cell.lagMs}ms</span>
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
            <div className="mt-2 text-[10px] font-mono text-slate-500">
              {isIntuitive
                ? '* includes the modelled heart twist (synced to chest-motion timing when active). Dashes mean a signal is missing or warming up.'
                : `* torsion lag is ${scgLive ? 'SCG-anchored (PEP + 0.78·LVET)' : 'QT-modelled (0.9·QT)'}. Lag = column event − row event. Needs ≥${MIN_BEATS_FOR_STATS} beats with both channels.`}
            </div>
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Multi-Modal Cardiac Electromechanical Coupling"
          classicalBody="Each heartbeat produces phase-locked signatures in a fixed sequence: electrical depolarization (ECG R-peak), aortic valve opening after the pre-ejection period (SCG, PEP), and peripheral pulse arrival (PPG, PAT). PTT = PAT − PEP isolates vascular transit. Beat-to-beat jitter in each lag measures how tightly the electrical and mechanical systems are coupled. LV torsion is shown as a model driven by measured QT and beat timing, not a direct measurement."
          classicalFormula="PTT = PAT − PEP · stability = 100·e^(−σ_lag / 20 ms)"
          frontierTitle="Cardiac Bioinformation Reference Carrier Hypothesis"
          frontierBody="Burleson & Schwartz (2005, Fig. 2) proposed that helical cardiac torsion, electromagnetic dipole radiation, acoustic heart sounds, and vascular pressure waves act together as a synchronized systemic reference carrier, providing a coherent timing scaffold across peripheral tissues. The dB carrier index shown in this lens is a heuristic transform of composite signal quality, not a measured SNR."
          frontierCitation="Burleson & Schwartz (2005) Medical Hypotheses 64:1109–1116, Fig. 2"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
