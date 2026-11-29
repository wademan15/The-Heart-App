import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCcw,
  Navigation,
  Pause,
  Play,
  Flag,
  TrendingDown,
  Square,
  ChevronDown,
  ChevronUp,
  Download,
  Trash2,
  Ghost
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  Baseline,
  EngineState,
  EpisodeMetrics,
  HysteresisEpisode,
  HysteresisPhase,
  MAX_EPISODES,
  TrajPoint,
  createEngineState,
  currentEpisodePoints,
  downloadText,
  endEpisode,
  episodesToCsv,
  liveEpisodeMetrics,
  loadEpisodes,
  loadGhostId,
  manualStartLoad,
  manualStartRecovery,
  pushSample,
  saveEpisodes,
  saveGhostId
} from '../../services/hysteresisEngine';

import type { CimvaCsdMetrics, DiagnosticsMetrics } from '../../types';
import { HrCorrectionToggleStrip } from './research/ResearchTelemetryStrips';

interface HysteresisPoint {
  hr: number;
  hrv: number;
}

interface HysteresisModuleProps {
  id: string;
  index: number;
  history: HysteresisPoint[];
  area: number;
  elasticity: number;
  cimvaCsd?: CimvaCsdMetrics;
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

interface FrozenView {
  traj: TrajPoint[];
  episodePts: TrajPoint[];
  peakAt: number | null;
  baseline: Baseline | null;
  phase: HysteresisPhase;
  metrics: EpisodeMetrics | null;
}

const TRAIL_MS = 3 * 60 * 1000;
const RECENT_EPISODE_SHOW_MS = 2 * 60 * 1000;

const C = {
  load: [251, 191, 36],
  recovery: [45, 212, 191],
  ghost: [167, 139, 250]
};
const rgba = (c: number[], a: number) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a.toFixed(2)})`;

const elasticityState = (e: number | null, plain = false) =>
  e == null
    ? { label: plain ? 'Resting steady' : 'Steady state', color: '#94a3b8' }
    : e >= 0.75
      ? { label: plain ? 'Quick bounce-back' : 'Elastic rebound', color: '#2dd4bf' }
      : e >= 0.45
        ? { label: plain ? 'Slowly settling' : 'Moderate lag', color: '#fbbf24' }
        : { label: plain ? 'Still catching up' : 'Slow recovery', color: '#fb7185' };

const fmt = (v: number | null | undefined, d = 0) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d));

const timeLabel = (t: number) =>
  new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const HysteresisModule: React.FC<HysteresisModuleProps> = ({
  id,
  index,
  history,
  cimvaCsd,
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
  const lens = globalLens;
  const isIntuitive = lens === 'INTUITIVE';
  const isFrontier = lens === 'FRONTIER';

  const engineRef = useRef<EngineState>(createEngineState());
  const [ver, setVer] = useState(0);
  const [episodes, setEpisodes] = useState<HysteresisEpisode[]>(() => loadEpisodes());
  const [ghostId, setGhostId] = useState<string | null>(() => loadGhostId());
  const [showArrows, setShowArrows] = useState(true);
  const [frozen, setFrozen] = useState<FrozenView | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const lastSeenRef = useRef<{ len: number; hr: number; hrv: number } | null>(null);

  const addEpisode = useCallback((ep: HysteresisEpisode) => {
    setEpisodes(prev => {
      const next = [ep, ...prev.filter(e => e.id !== ep.id)].slice(0, MAX_EPISODES);
      saveEpisodes(next);
      return next;
    });
  }, []);

  // Feed one sample per new beat-level update from the worker.
  useEffect(() => {
    if (!isPowered || !history || history.length === 0) return;
    const last = history[history.length - 1];
    const seen = lastSeenRef.current;
    if (seen && seen.len === history.length && seen.hr === last.hr && seen.hrv === last.hrv) return;
    lastSeenRef.current = { len: history.length, hr: last.hr, hrv: last.hrv };
    const done = pushSample(engineRef.current, last.hr, last.hrv);
    if (done) addEpisode(done);
    setVer(v => v + 1);
  }, [history, isPowered, addEpisode]);

  const eng = engineRef.current;
  const now = Date.now();
  const liveMetrics = useMemo(() => liveEpisodeMetrics(eng, now), [ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastEpisode = episodes[0] ?? null;
  const recentEpisode =
    lastEpisode && now - lastEpisode.endedAt < RECENT_EPISODE_SHOW_MS && eng.episodeStart == null ? lastEpisode : null;
  const ghostEpisode = episodes.find(e => e.id === ghostId) ?? null;

  const view: FrozenView = frozen ?? {
    traj: eng.traj,
    episodePts: eng.episodeStart != null ? currentEpisodePoints(eng) : recentEpisode ? recentEpisode.points : [],
    peakAt: eng.episodeStart != null ? eng.peakAt : recentEpisode ? recentEpisode.peakAt : null,
    baseline: eng.baseline,
    phase: eng.phase,
    metrics: liveMetrics ?? recentEpisode?.metrics ?? null
  };
  const shownMetrics = view.metrics ?? lastEpisode?.metrics ?? null;
  const hasEpisodeNow = view.metrics != null;
  const elast = elasticityState(hasEpisodeNow ? view.metrics!.elasticity : null, isIntuitive);

  const drawRef = useRef({ view, ghost: ghostEpisode, showArrows, isDarkMode, isIntuitive });
  drawRef.current = { view, ghost: ghostEpisode, showArrows, isDarkMode, isIntuitive };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { view: v, ghost, showArrows: arrows, isDarkMode: dark, isIntuitive: plain } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 40;
    const padR = 14;
    const padT = 20;
    const padB = 30;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);
    const tNow = Date.now();

    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
    for (let i = 1; i < 4; i++) {
      const gx = padL + (plotW * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();
    }
    for (let j = 1; j < 3; j++) {
      const gy = padT + (plotH * j) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    const trail = v.traj.filter(p => p.t >= tNow - TRAIL_MS);
    const ep = v.episodePts;
    const ghostPts = ghost ? ghost.points : [];
    const base = v.baseline;

    if (trail.length < 3 && ep.length < 3) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        plain ? 'Listening to your heart… sit still for ~30 s' : 'Calibrating resting HR × RMSSD baseline…',
        width / 2,
        height / 2
      );
      ctx.textAlign = 'left';
      return;
    }

    const all = [...trail, ...ep, ...ghostPts];
    const hrs = all.map(p => p.hr);
    const hrvs = all.map(p => p.hrv);
    if (base) {
      hrs.push(base.hr - 2 * base.hrSd - 2, base.hr + 2 * base.hrSd + 2);
      hrvs.push(base.hrv - 2 * base.hrvSd - 4, base.hrv + 2 * base.hrvSd + 4);
    }
    const minHr = Math.max(35, Math.floor((Math.min(...hrs) - 4) / 5) * 5);
    const maxHr = Math.min(210, Math.ceil((Math.max(...hrs) + 4) / 5) * 5);
    const minHrv = Math.max(0, Math.floor((Math.min(...hrvs) - 5) / 10) * 10);
    const maxHrv = Math.min(300, Math.ceil((Math.max(...hrvs) + 5) / 10) * 10);
    const spanHr = Math.max(15, maxHr - minHr);
    const spanHrv = Math.max(20, maxHrv - minHrv);
    const mapX = (hr: number) => padL + ((hr - minHr) / spanHr) * plotW;
    const mapY = (hrv: number) => padT + plotH - ((hrv - minHrv) / spanHrv) * plotH;

    const tracePath = (pts: TrajPoint[]) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(mapX(p.hr), mapY(p.hrv)) : ctx.lineTo(mapX(p.hr), mapY(p.hrv))));
    };

    // Resting baseline ellipse (±2σ)
    if (base) {
      const rx = (Math.max(2, 2 * base.hrSd) / spanHr) * plotW;
      const ry = (Math.max(4, 2 * base.hrvSd) / spanHrv) * plotH;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(mapX(base.hr), mapY(base.hrv), rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(71, 85, 105, 0.07)';
      ctx.fill();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.4)';
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(plain ? 'your calm zone' : 'rest ±2σ', mapX(base.hr), mapY(base.hrv) - ry - 3);
      ctx.textAlign = 'left';
    }

    // Ghost reference episode (violet dashed)
    if (ghostPts.length >= 3) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = rgba(C.ghost, 0.6);
      ctx.lineWidth = 1.4;
      tracePath(ghostPts);
      ctx.stroke();
      ctx.restore();
    }

    // Context trail (last 3 min, faint)
    if (trail.length >= 2) {
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(71, 85, 105, 0.25)';
      ctx.lineWidth = 1;
      tracePath(trail);
      ctx.stroke();
    }

    // Episode loop: shaded area + load (amber) / recovery (teal) paths
    if (ep.length >= 3) {
      tracePath(ep);
      ctx.closePath();
      ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.07)' : 'rgba(13, 148, 136, 0.07)';
      ctx.fill();

      const peakAt = v.peakAt ?? Infinity;
      let lastArrow = { x: mapX(ep[0].hr), y: mapY(ep[0].hrv) };
      for (let i = 1; i < ep.length; i++) {
        const a = ep[i - 1];
        const b = ep[i];
        const x1 = mapX(a.hr);
        const y1 = mapY(a.hrv);
        const x2 = mapX(b.hr);
        const y2 = mapY(b.hrv);
        const col = b.t <= peakAt ? C.load : C.recovery;
        ctx.strokeStyle = rgba(col, 0.9);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (arrows && Math.hypot(x2 - lastArrow.x, y2 - lastArrow.y) > 46) {
          const ang = Math.atan2(y2 - y1, x2 - x1);
          const head = 6;
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6));
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6));
          ctx.stroke();
          lastArrow = { x: x2, y: y2 };
        }
      }
      ctx.beginPath();
      ctx.arc(mapX(ep[0].hr), mapY(ep[0].hrv), 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = dark ? '#94a3b8' : '#475569';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Live marker (steady, no pulsing)
    const live = v.traj[v.traj.length - 1];
    if (live) {
      ctx.beginPath();
      ctx.arc(mapX(live.hr), mapY(live.hrv), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#2dd4bf';
      ctx.fill();
      ctx.strokeStyle = dark ? '#ffffff' : '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Axes
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${minHr}`, padL, padT + plotH + 12);
    ctx.textAlign = 'right';
    ctx.fillText(`${maxHr}`, padL + plotW, padT + plotH + 12);
    ctx.textAlign = 'center';
    ctx.fillText(plain ? 'heart speed →' : 'HR (bpm) →', padL + plotW / 2, padT + plotH + 24);
    ctx.textAlign = 'right';
    ctx.fillText(`${maxHrv}`, padL - 5, padT + 9);
    ctx.fillText(`${minHrv}`, padL - 5, padT + plotH);
    ctx.save();
    ctx.translate(11, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText(plain ? 'calm signal ↑' : 'RMSSD (ms) ↑', 0, 0);
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.font = '10px monospace';
    ctx.fillStyle = rgba(C.load, 1);
    ctx.fillText(plain ? '● effort' : '● load', padL + 4, padT - 7);
    ctx.fillStyle = rgba(C.recovery, 1);
    ctx.fillText(plain ? '● bounce-back' : '● recovery', padL + 62, padT - 7);
    if (ghostPts.length >= 3) {
      ctx.fillStyle = rgba(C.ghost, 1);
      ctx.fillText(plain ? '┄ earlier' : '┄ ghost', padL + 150, padT - 7);
    }
  };

  // --- Actions -------------------------------------------------------------
  const phase = eng.phase;
  const onPhaseAction = () => {
    const e = engineRef.current;
    if (e.phase === 'LOAD') manualStartRecovery(e);
    else if (e.phase === 'RECOVERY') {
      const done = endEpisode(e);
      if (done) addEpisode(done);
    } else manualStartLoad(e);
    setVer(v => v + 1);
  };
  const phaseBtn =
    phase === 'LOAD'
      ? { label: isIntuitive ? 'Start Cool-down' : 'Start Recovery', icon: <TrendingDown className="w-3.5 h-3.5" />, accent: 'emerald' as const }
      : phase === 'RECOVERY'
        ? { label: isIntuitive ? 'Done' : 'End Episode', icon: <Square className="w-3.5 h-3.5" />, accent: 'cyan' as const }
        : { label: isIntuitive ? 'Start Effort' : 'Start Load', icon: <Flag className="w-3.5 h-3.5" />, accent: 'amber' as const };

  const toggleFreeze = () => {
    setFrozen(prev =>
      prev
        ? null
        : {
            traj: eng.traj.slice(),
            episodePts: view.episodePts.slice(),
            peakAt: view.peakAt,
            baseline: eng.baseline ? { ...eng.baseline } : null,
            phase: eng.phase,
            metrics: view.metrics
          }
    );
  };

  const toggleGhost = (epId: string) => {
    const next = ghostId === epId ? null : epId;
    setGhostId(next);
    saveGhostId(next);
  };

  const deleteEpisode = (epId: string) => {
    setEpisodes(prev => {
      const next = prev.filter(e => e.id !== epId);
      saveEpisodes(next);
      return next;
    });
    if (ghostId === epId) {
      setGhostId(null);
      saveGhostId(null);
    }
  };

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 5000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  const onClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setEpisodes([]);
    saveEpisodes([]);
    setGhostId(null);
    saveGhostId(null);
    setConfirmClear(false);
  };

  const stamp = new Date().toISOString().slice(0, 10);
  const exportCsv = () => downloadText(`hysteresis-episodes-${stamp}.csv`, episodesToCsv(episodes), 'text/csv');
  const exportJson = () =>
    downloadText(`hysteresis-episodes-${stamp}.json`, JSON.stringify(episodes, null, 2), 'application/json');

  // --- Copy by lens ----------------------------------------------------------
  const phaseText: Record<HysteresisPhase, string> = isIntuitive
    ? { CALIBRATING: 'Learning your calm', REST: 'Resting', LOAD: 'Effort', RECOVERY: 'Bouncing back' }
    : isFrontier
      ? { CALIBRATING: 'Equilibrium sampling', REST: 'Ground state', LOAD: 'Loading branch', RECOVERY: 'Unloading branch' }
      : { CALIBRATING: 'Calibrating baseline', REST: 'Rest', LOAD: 'Load', RECOVERY: 'Recovery' };

  const subtitle = `${phaseText[view.phase]} · ${
    hasEpisodeNow
      ? elast.label
      : view.phase === 'CALIBRATING'
        ? isIntuitive ? 'getting to know you' : 'gathering baseline'
        : isIntuitive ? 'no effort yet' : 'no load episode'
  }${frozen ? (isIntuitive ? ' · Paused' : ' · Frozen') : ''}`;

  const m = view.metrics;
  const coachingCue = (() => {
    if (view.phase === 'CALIBRATING')
      return isIntuitive
        ? 'Sit comfortably for about 30 seconds so the loop can learn what calm looks like for you.'
        : 'Sampling resting HR and RMSSD for ~30 s to set the ±2σ baseline before episode detection starts.';
    if (view.phase === 'REST' && !m)
      return isIntuitive
        ? 'You are at rest. Do a short effort (stairs, squats, brisk walk) or tap Start Effort, then rest to see how cleanly you bounce back.'
        : `Steady state near ${fmt(eng.baseline?.hr)} bpm / ${fmt(eng.baseline?.hrv)} ms. A sustained rise of +10 bpm opens a load episode automatically, or tap Start Load.`;
    if (view.phase === 'LOAD')
      return isIntuitive
        ? 'Effort in progress. When you stop, the line will curve back toward your calm zone.'
        : `Load branch: HR +${fmt(m?.rise)} bpm above baseline, RMSSD nadir ${fmt(m?.nadirHrv)} ms. Recovery is detected once HR falls 3 bpm below peak for 5 s.`;
    if (m && m.elasticity >= 0.75)
      return isIntuitive
        ? 'Nice clean bounce-back. Your heart is settling quickly and your calm signal is returning.'
        : `Elastic recovery: HRR60 ${fmt(m.hrr60)} bpm, RMSSD ${fmt(m.hrvRecovery * 100)}% regained. Narrow loop (lag ${fmt(m.lagIndex)}).`;
    if (m && m.elasticity >= 0.45)
      return isIntuitive
        ? 'Recovering. Long, slow exhales through the nose help your calm signal catch up.'
        : `Vagal reactivation is lagging HR (RMSSD τ ${fmt(m.hrvTau)} s). Extended exhales (≈6 breaths/min) can shorten the return arc.`;
    return isIntuitive
      ? 'Your heart is still catching its breath. Sit or lie down and breathe slowly; it is normal after hard effort.'
      : `Slow recovery: HRR60 ${fmt(m?.hrr60)} bpm, RMSSD ${fmt((m?.hrvRecovery ?? 0) * 100)}% regained. Compare against prior episodes before reading into it; fatigue, heat, and caffeine all widen the loop.`;
  })();

  const L = isIntuitive
    ? { hrr: 'Heart Slow-down (60 s)', rec: 'Calm Signal Back', el: 'Bounce-back Score', lag: 'Loop Width', tau: 'Calm Return Time', rise: 'Effort Size' }
    : isFrontier
      ? { hrr: 'HRR60 · Unload Rate', rec: 'Vagal Restoration', el: 'Elastic Fraction', lag: 'Dissipation (Loop Area)', tau: 'Relaxation τ (RMSSD)', rise: 'Load Amplitude' }
      : { hrr: 'HRR60', rec: 'RMSSD Recovery', el: 'Elasticity', lag: 'Lag Index', tau: 'RMSSD τ₆₃', rise: 'HR Rise' };

  const metricSrcLabel = hasEpisodeNow
    ? view.phase === 'LOAD' || view.phase === 'RECOVERY'
      ? isIntuitive ? 'happening now' : 'live episode'
      : 'just finished'
    : lastEpisode
      ? `last · ${timeLabel(lastEpisode.startedAt)}`
      : isIntuitive ? 'no effort yet' : 'no episode yet';

  // Trend sparkline across stored episodes (oldest → newest)
  const trend = episodes.slice().reverse();

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const panel = isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-white border-slate-200';
  const btn = `inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border transition-colors ${
    isDarkMode ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-600 hover:bg-slate-100'
  }`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Bounce-Back Loop', empirical: 'Autonomic Hysteresis Loop' }}
      subtitle={subtitle}
      icon={<RefreshCcw className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'BOUNCE' : 'ELAST'}
          value={hasEpisodeNow ? m!.elasticity.toFixed(2) : '—'}
          accentColor={elast.color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={isIntuitive ? 'Bounce-back' : 'Hysteresis'}
      coachingAccentColor={elast.color}
      haloAccentHex={elast.color}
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
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <ActionToggleButton
              active={phase === 'LOAD' || phase === 'RECOVERY'}
              onClick={onPhaseAction}
              icon={phaseBtn.icon}
              label={phaseBtn.label}
              accent={phaseBtn.accent}
              isDarkMode={isDarkMode}
              disabled={!!frozen || eng.traj.length < 3}
              title={isIntuitive ? 'Tell it when you start and stop an effort (it also notices on its own)' : 'Mark the episode phase by hand (auto-detection also runs)'}
            />
          }
          right={
            <>
              <ActionToggleButton
                active={showArrows}
                onClick={() => setShowArrows(v => !v)}
                icon={<Navigation className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Arrows' : 'Vectors'}
                accent="emerald"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={!!frozen}
                onClick={toggleFreeze}
                icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-60 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${frozen ? 'f' : ver}-${ghostId}-${showArrows}-${isDarkMode}-${lens}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Loop showing your heart going up with effort and coming back down' : 'Heart rate versus RMSSD hysteresis loop with resting baseline zone and load and recovery paths'}
          />
        </div>

        <div className={`text-[11px] ${subtle} -mt-2`}>
          {isIntuitive ? 'Numbers from' : 'Metrics'}: {metricSrcLabel}
          {eng.baseline && (
            <>
              {' '}
              · {isIntuitive ? 'calm' : 'baseline'} {fmt(eng.baseline.hr)} bpm / {fmt(eng.baseline.hrv)} ms
            </>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={L.el}
            value={fmt(shownMetrics?.elasticity, 2)}
            sublabel={shownMetrics ? elasticityState(shownMetrics.elasticity, isIntuitive).label : isIntuitive ? 'do an effort first' : 'needs an episode'}
            tooltip={
              isIntuitive
                ? '0 to 1. How well your heart rate came back down and your calm signal came back after effort. Closer to 1 is better.'
                : '0–1. Half from how far HR fell in 60 s vs. how far it rose, half from how much RMSSD has returned to baseline.'
            }
            accentColor={shownMetrics ? elasticityState(shownMetrics.elasticity).color : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.hrr}
            value={fmt(shownMetrics?.hrr60)}
            unit={isIntuitive ? 'beats/min' : 'bpm'}
            sublabel={isIntuitive ? `after 30 s: ${fmt(shownMetrics?.hrr30)}` : `30 s: ${fmt(shownMetrics?.hrr30)} bpm`}
            tooltip={isIntuitive ? 'How much your heart rate dropped in the minute after you stopped. Bigger is better.' : 'Heart-rate recovery: drop from peak HR 60 s after the peak.'}
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.rec}
            value={shownMetrics ? fmt(shownMetrics.hrvRecovery * 100) : '—'}
            unit="%"
            sublabel={isIntuitive ? `lowest ${fmt(shownMetrics?.nadirHrv)} ms` : `nadir ${fmt(shownMetrics?.nadirHrv)} ms`}
            tooltip={isIntuitive ? 'How much of your calm signal has come back since the effort.' : 'Share of the RMSSD drop that has come back toward your resting baseline.'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.tau}
            value={fmt(shownMetrics?.hrvTau)}
            unit={isIntuitive ? 'sec' : 's'}
            sublabel={isIntuitive ? `heart rate: ${fmt(shownMetrics?.hrTau)} sec` : `HR τ ${fmt(shownMetrics?.hrTau)} s`}
            tooltip={isIntuitive ? 'About how long it takes to get most of the way back to calm. Shorter is better.' : 'Time to regain 63% of the RMSSD deficit (and of the HR rise).'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.lag}
            value={fmt(shownMetrics?.lagIndex)}
            unit="/100"
            sublabel={isIntuitive ? 'lower = cleaner return' : 'normalised loop area'}
            tooltip={isIntuitive ? 'How far apart the way up and the way back are. A thin loop means you returned along the same path.' : "Area enclosed by the load and recovery paths, scaled to the episode's own size. Lower = tighter, more reversible."}
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.rise}
            value={fmt(shownMetrics?.rise)}
            unit={isIntuitive ? 'beats/min' : 'bpm'}
            sublabel={isIntuitive ? `top ${fmt(shownMetrics?.peakHr)}` : `peak ${fmt(shownMetrics?.peakHr)} bpm`}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Weber RMSSD 35.5 ms Recovery Split & Critical Slowing Down Status */}
        {cimvaCsd?.ready && (
          <div className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${panel}`}>
            <span className={subtle}>
              Weber Split (35.5 ms):{' '}
              <strong className={cimvaCsd.weberFastRecovery ? 'text-teal-400' : 'text-amber-400'}>
                {cimvaCsd.weberFastRecovery ? 'Fast Post-Stress Recovery' : 'Slow Recovery Cohort'}
              </strong>
            </span>
            <span className={subtle}>
              CSD State:{' '}
              <strong
                className={
                  cimvaCsd.csdRiskLevel === 'TIPPING_RISK'
                    ? 'text-rose-400'
                    : cimvaCsd.csdRiskLevel === 'EARLY_WARNING'
                      ? 'text-amber-400'
                      : 'text-teal-400'
                }
              >
                {cimvaCsd.csdRiskLevel.replace(/_/g, ' ')}
              </strong>{' '}
              · Lag-1 AC {cimvaCsd.lag1Autocorr.toFixed(2)} · Rec Rate {cimvaCsd.postPerturbationRecoveryRate.toFixed(2)}
            </span>
          </div>
        )}

        {/* Track 2: Multiscale Heart Rate Asymmetry (PI/GI/EI lags 1–4 & scales 1–4) + Baroreflex Pressor/Depressor Hysteresis */}
        {diagnostics?.multiscaleHra && (
          <div className={`rounded-xl border p-3 space-y-2.5 ${panel}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className={`uppercase tracking-wider font-semibold ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}`}>
                {isIntuitive ? 'Slowing vs. Speeding Asymmetry' : 'Multiscale HRA (Porta PI · Guzik GI · Ehlers EI)'}
              </span>
              <span className={subtle}>
                Baroreflex Pressor/Depressor Ratio:{' '}
                <strong className={isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}>
                  {diagnostics.multiscaleHra.ready ? diagnostics.multiscaleHra.baroreflexHysteresisRatio.toFixed(2) : '—'}
                </strong>
                {diagnostics.multiscaleHra.ready && (
                  <>
                    {' '}
                    · Pressor {diagnostics.multiscaleHra.pressorGainSlope.toFixed(1)} / Depressor{' '}
                    {diagnostics.multiscaleHra.depressorGainSlope.toFixed(1)} ms
                  </>
                )}
              </span>
            </div>
            {diagnostics.multiscaleHra.ready ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px] font-mono tabular-nums">
                <div className="overflow-x-auto">
                  <div className={`text-[10px] uppercase tracking-wider mb-1 ${subtle}`}>By Beat Lag (m = 1…4)</div>
                  <table className="w-full">
                    <thead className={subtle}>
                      <tr className="text-left">
                        <th className="py-0.5 pr-2 font-normal">Lag</th>
                        <th className="py-0.5 pr-2 font-normal">PI%</th>
                        <th className="py-0.5 pr-2 font-normal">GI%</th>
                        <th className="py-0.5 font-normal">EI</th>
                      </tr>
                    </thead>
                    <tbody className={isDarkMode ? 'text-slate-200' : 'text-slate-700'}>
                      {diagnostics.multiscaleHra.byLag.map(row => (
                        <tr key={`lag-${row.lagOrScale}`} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-200'}>
                          <td className="py-0.5 pr-2 text-slate-400">m={row.lagOrScale}</td>
                          <td className="py-0.5 pr-2">{row.portaPi.toFixed(1)}%</td>
                          <td className="py-0.5 pr-2 text-teal-400">{row.guzikGi.toFixed(1)}%</td>
                          <td className="py-0.5 text-amber-400">{row.ehlersEi >= 0 ? '+' : ''}{row.ehlersEi.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="overflow-x-auto">
                  <div className={`text-[10px] uppercase tracking-wider mb-1 ${subtle}`}>Coarse-Grained Scales (τ = 1…4)</div>
                  <table className="w-full">
                    <thead className={subtle}>
                      <tr className="text-left">
                        <th className="py-0.5 pr-2 font-normal">Scale</th>
                        <th className="py-0.5 pr-2 font-normal">PI%</th>
                        <th className="py-0.5 pr-2 font-normal">GI%</th>
                        <th className="py-0.5 font-normal">EI</th>
                      </tr>
                    </thead>
                    <tbody className={isDarkMode ? 'text-slate-200' : 'text-slate-700'}>
                      {diagnostics.multiscaleHra.byScale.map(row => (
                        <tr key={`scale-${row.lagOrScale}`} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-200'}>
                          <td className="py-0.5 pr-2 text-slate-400">τ={row.lagOrScale}</td>
                          <td className="py-0.5 pr-2">{row.portaPi.toFixed(1)}%</td>
                          <td className="py-0.5 pr-2 text-cyan-400">{row.guzikGi.toFixed(1)}%</td>
                          <td className="py-0.5 text-amber-400">{row.ehlersEi >= 0 ? '+' : ''}{row.ehlersEi.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className={`text-[11px] font-mono ${subtle}`}>Gathering beats for multiscale HRA & pressor/depressor asymmetry…</div>
            )}
          </div>
        )}

        {/* Per-module Sacha/de Geus HR-Corrected HRV Toggle */}
        {diagnostics && <HrCorrectionToggleStrip metrics={diagnostics} compact />}

        {/* Episode ledger */}
        <div className={`rounded-xl border ${panel}`}>
          <button
            type="button"
            onClick={() => setLedgerOpen(o => !o)}
            className={`w-full flex items-center justify-between px-3 py-2 text-[12px] font-medium ${
              isDarkMode ? 'text-slate-200' : 'text-slate-700'
            }`}
          >
            <span>
              {isIntuitive ? 'Past bounce-backs' : 'Episode ledger'} ({episodes.length}/{MAX_EPISODES})
            </span>
            <span className="flex items-center gap-3">
              {trend.length >= 2 && (
                <svg width="84" height="20" viewBox="0 0 84 20" aria-label={isIntuitive ? 'Bounce-back score over time' : 'Elasticity trend across episodes'}>
                  <polyline
                    fill="none"
                    stroke="#2dd4bf"
                    strokeWidth="1.5"
                    points={trend
                      .map((e, i) => `${(i / (trend.length - 1)) * 80 + 2},${18 - e.metrics.elasticity * 16}`)
                      .join(' ')}
                  />
                </svg>
              )}
              {ledgerOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {ledgerOpen && (
            <div className="px-3 pb-3 flex flex-col gap-2">
              {episodes.length === 0 ? (
                <div className={`text-[11px] ${subtle}`}>
                  {isIntuitive
                    ? 'Nothing saved yet. Each effort and recovery is saved by itself when it finishes.'
                    : 'No episodes yet. Episodes are saved automatically when a load and recovery completes.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] tabular-nums">
                    <thead className={subtle}>
                      <tr className="text-left">
                        <th className="py-1 pr-2 font-normal">When</th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Top' : 'Peak'}</th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Drop' : 'HRR60'}</th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Calm back' : 'RMSSD'}</th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Score' : 'Elast'}</th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Loop' : 'Lag'}</th>
                        <th className="py-1 font-normal" />
                      </tr>
                    </thead>
                    <tbody className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
                      {episodes.map(e => (
                        <tr key={e.id} className={isDarkMode ? 'border-t border-slate-800' : 'border-t border-slate-200'}>
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {timeLabel(e.startedAt)}
                            {e.manual ? (isIntuitive ? ' · by hand' : ' ·m') : ''}
                          </td>
                          <td className="py-1 pr-2">{fmt(e.metrics.peakHr)}</td>
                          <td className="py-1 pr-2">{fmt(e.metrics.hrr60)}</td>
                          <td className="py-1 pr-2">{fmt(e.metrics.hrvRecovery * 100)}%</td>
                          <td className="py-1 pr-2" style={{ color: elasticityState(e.metrics.elasticity).color }}>
                            {e.metrics.elasticity.toFixed(2)}
                          </td>
                          <td className="py-1 pr-2">{fmt(e.metrics.lagIndex)}</td>
                          <td className="py-1 whitespace-nowrap text-right">
                            <button
                              type="button"
                              onClick={() => toggleGhost(e.id)}
                              title={isIntuitive ? 'Show this one faintly on the chart to compare' : 'Overlay this episode as a ghost reference'}
                              className={`p-1 rounded ${ghostId === e.id ? 'text-violet-400' : subtle}`}
                              aria-pressed={ghostId === e.id}
                            >
                              <Ghost className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteEpisode(e.id)}
                              title={isIntuitive ? 'Delete this one' : 'Delete this episode'}
                              className={`p-1 rounded ${subtle} hover:text-rose-400`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={exportCsv} disabled={!episodes.length}>
                  <Download className="w-3.5 h-3.5" /> {isIntuitive ? 'Spreadsheet' : 'CSV'}
                </button>
                <button type="button" className={btn} onClick={exportJson} disabled={!episodes.length}>
                  <Download className="w-3.5 h-3.5" /> {isIntuitive ? 'Data file' : 'JSON'}
                </button>
                <button
                  type="button"
                  className={`${btn} ${confirmClear ? '!border-rose-500 !text-rose-400' : ''}`}
                  onClick={onClear}
                  disabled={!episodes.length}
                >
                  <Trash2 className="w-3.5 h-3.5" /> {confirmClear ? (isIntuitive ? 'Tap again to delete all' : 'Tap again to clear all') : isIntuitive ? 'Delete all' : 'Clear'}
                </button>
              </div>
            </div>
          )}
        </div>

        <DualLensPanel
          classicalTitle="Heart-Rate Recovery & Vagal Reactivation Lag"
          classicalBody="Plots smoothed heart rate against RMSSD. During load (amber) HR climbs while RMSSD falls; during recovery (teal) HR usually drops faster than vagal tone returns, so the return path sits below the outbound one and the two enclose a loop. The module detects episodes against your resting ±2σ baseline and reports HRR30/60, the 63% recovery time of RMSSD and HR, the share of RMSSD regained, and a size-normalised loop area. At steady rest no episode exists, so no score is shown."
          classicalFormula="Elasticity = ½·min(1, HRR60 / ΔHR) + ½·min(1, ΔRMSSD_regained / ΔRMSSD_lost) · Lag = 200·½|Σ(xᵢyᵢ₊₁ − xᵢ₊₁yᵢ)|"
          frontierTitle="Autonomic Stress–Strain Work Loop"
          frontierBody="Read as a stress–strain curve, the loading and unloading branches enclose energy that is dissipated rather than returned. A narrow loop that closes back inside the rest zone behaves like an elastic material; a wide loop that ends outside it suggests residual strain (fatigue, heat, dehydration). Comparing ghost episodes over days turns this into a longitudinal elasticity test. This framing is a heuristic analogy, not an established clinical measure."
          frontierCitation="Cole et al. (1999) NEJM HRR · Imai et al. (1994) JACC vagal reactivation · Stanley et al. (2013) Sports Med"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
