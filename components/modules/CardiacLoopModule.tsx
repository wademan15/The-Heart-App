import React, { useContext, useEffect, useRef, useState } from 'react';
import { Activity, Pause, Play, Bookmark, Trash2, Check, X } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  EcgSample,
  GRID_STEP_MS,
  LoopBeat,
  LoopBeatTracker,
  autoTauSteps,
  clearTemplate,
  detrend,
  estimateSampleRate,
  loadTemplate,
  loopShape,
  medianBeat,
  recentMonotonic,
  saveTemplate
} from '../../services/cardiacLoop';
import type { DiagnosticsMetrics } from '../../types';
import { BaselliClosedLoopPanel } from './research/ResearchTelemetryStrips';

interface CardiacLoopModuleProps {
  id: string;
  index: number;
  ecgBuffer: React.MutableRefObject<{ i: number; v: number }[]>;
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

type ViewMode = 'beat' | 'sweep';
type TauOption = 'auto' | 10 | 20 | 40; // ms
const OVERLAY_BEATS = 8;
const SWEEP_WINDOW_MS = 1800;
const TEMPLATE_MIN_BEATS = 6;

interface LoopStats {
  beats: number;
  consistency: number | null; // %, rolling mean of last 8
  area: number | null; // mV²
  openness: number | null; // %
  oddCount: number; // of last 30
  hr: number | null;
}

const EMPTY_STATS: LoopStats = { beats: 0, consistency: null, area: null, openness: null, oddCount: 0, hr: null };

export const CardiacLoopModule: React.FC<CardiacLoopModuleProps> = ({
  id,
  index,
  ecgBuffer,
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
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';

  const [view, setView] = useState<ViewMode>('beat');
  const [tauOption, setTauOption] = useState<TauOption>('auto');
  const [isFrozen, setIsFrozen] = useState(false);
  const [template, setTemplate] = useState(() => loadTemplate());
  const [confirmClear, setConfirmClear] = useState(false);
  const [stats, setStats] = useState<LoopStats>(EMPTY_STATS);
  const [fs, setFs] = useState(130);
  const [tauMs, setTauMs] = useState(20);

  const trackerRef = useRef(new LoopBeatTracker(30));
  const templatePtsRef = useRef<Float32Array | null>(template ? Float32Array.from(template.pts) : null);
  const frozenBeatsRef = useRef<LoopBeat[] | null>(null);
  const frozenSweepRef = useRef<EcgSample[] | null>(null);
  const procRef = useRef({ lastProc: 0, scale: 0, tauSteps: 4 });

  const liveRef = useRef({ view, tauOption, isFrozen, isDarkMode, isIntuitive });
  liveRef.current = { view, tauOption, isFrozen, isDarkMode, isIntuitive };

  useEffect(() => {
    templatePtsRef.current = template ? Float32Array.from(template.pts) : null;
  }, [template]);

  // Auto-cancel the two-step clear after a few seconds
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  const resolveTauSteps = (opt: TauOption, ref: Float32Array | null) =>
    opt === 'auto' ? autoTauSteps(ref) : Math.max(1, Math.round(opt / GRID_STEP_MS));

  const publishStats = (beats: LoopBeat[], tauSteps: number) => {
    const recent = beats.slice(-OVERLAY_BEATS);
    const last = beats[beats.length - 1];
    const shape = last ? loopShape(last.pts, tauSteps) : null;
    const rr = beats.slice(-8).map(b => b.rrMs).filter((x): x is number => x !== null);
    setStats({
      beats: beats.length,
      consistency: recent.length ? (recent.reduce((s, b) => s + b.corr, 0) / recent.length) * 100 : null,
      area: shape ? shape.area : null,
      openness: shape ? shape.openness * 100 : null,
      oddCount: beats.filter(b => b.odd).length,
      hr: rr.length ? 60000 / (rr.reduce((s, x) => s + x, 0) / rr.length) : null
    });
  };

  const handleToggleFreeze = () => {
    if (!isFrozen) {
      frozenBeatsRef.current = trackerRef.current.beats.slice();
      frozenSweepRef.current = recentMonotonic(ecgBuffer.current || [], SWEEP_WINDOW_MS);
    } else {
      frozenBeatsRef.current = null;
      frozenSweepRef.current = null;
    }
    setIsFrozen(v => !v);
  };

  const cleanBeats = () => trackerRef.current.beats.filter(b => !b.odd).slice(-12);
  const canSetTemplate = cleanBeats().length >= TEMPLATE_MIN_BEATS;

  const handleSetTemplate = () => {
    const clean = cleanBeats();
    if (clean.length < TEMPLATE_MIN_BEATS) return;
    const med = medianBeat(clean.map(b => b.pts));
    if (!med) return;
    setTemplate(saveTemplate(med, clean.length));
    setConfirmClear(false);
  };

  const handleClearTemplate = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    clearTemplate();
    setTemplate(null);
    setConfirmClear(false);
  };

  // ---- Drawing helpers ----
  const drawGrid = (ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, dark: boolean) => {
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.13)' : 'rgba(15, 23, 42, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
    ctx.moveTo(cx + radius, cy);
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();
    // identity diagonal: V(t) = V(t − τ)
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(cx - radius * 0.7, cy + radius * 0.7);
    ctx.lineTo(cx + radius * 0.7, cy - radius * 0.7);
    ctx.stroke();
    ctx.setLineDash([]);
  };

  const traceBeat = (
    ctx: CanvasRenderingContext2D,
    pts: ArrayLike<number>,
    tau: number,
    cx: number,
    cy: number,
    scale: number
  ) => {
    ctx.beginPath();
    for (let k = tau; k < pts.length; k++) {
      const x = cx + pts[k] * scale;
      const y = cy - pts[k - tau] * scale;
      if (k === tau) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  const handleDraw = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { view: v, tauOption: opt, isFrozen: frozen, isDarkMode: dark, isIntuitive: plain } = liveRef.current;
    const proc = procRef.current;
    const tracker = trackerRef.current;
    const tpl = templatePtsRef.current;

    // Beat processing at 4 Hz (independent of frame rate)
    const now = performance.now();
    if (!frozen && now - proc.lastProc > 250) {
      proc.lastProc = now;
      const added = tracker.update(ecgBuffer.current || [], tpl);
      const ref = tpl ?? tracker.rollingReference();
      const steps = resolveTauSteps(opt, ref);
      const stepsChanged = steps !== proc.tauSteps;
      proc.tauSteps = steps;
      if (added.length || stepsChanged) {
        publishStats(tracker.beats, steps);
        setTauMs(steps * GRID_STEP_MS);
        setFs(Math.round(tracker.fs));
      }
    }
    const tau = proc.tauSteps;

    ctx.clearRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.44;
    drawGrid(ctx, cx, cy, radius, dark);

    const beats = (frozen && frozenBeatsRef.current) || tracker.beats;
    const overlay = beats.slice(-OVERLAY_BEATS);

    // Target extent → slow-smoothed scale (≈3 s time constant, no per-frame pulsing)
    let extent = 0;
    let sweepVals: number[] | null = null;
    let sweepTau = 1;
    if (v === 'sweep') {
      const run = (frozen && frozenSweepRef.current) || recentMonotonic(ecgBuffer.current || [], SWEEP_WINDOW_MS);
      if (run.length > 12) {
        const rate = estimateSampleRate(run);
        sweepVals = detrend(run, rate);
        sweepTau = Math.max(1, Math.round((tau * GRID_STEP_MS * rate) / 1000));
        for (const x of sweepVals) extent = Math.max(extent, Math.abs(x));
      }
    } else {
      for (const b of overlay) for (let k = 0; k < b.pts.length; k++) extent = Math.max(extent, Math.abs(b.pts[k]));
    }
    if (tpl) for (let k = 0; k < tpl.length; k++) extent = Math.max(extent, Math.abs(tpl[k]));
    if (extent > 0.02) {
      const target = (radius * 0.92) / extent;
      proc.scale = proc.scale <= 0 ? target : proc.scale + (target - proc.scale) * Math.min(1, dt / 3);
    }
    const scale = proc.scale;

    const hasData = v === 'sweep' ? !!sweepVals && sweepVals.length > sweepTau + 4 : overlay.length > 0;
    if (!hasData || scale <= 0) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        plain
          ? 'Waiting for a few clean heartbeats…'
          : v === 'beat' ? 'Waiting for clean beats from the ECG stream…' : 'Awaiting ECG stream for V(t) × V(t − τ)…',
        cx,
        cy - 8
      );
      ctx.textAlign = 'left';
      return;
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Template reference (amber dashed)
    if (tpl) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.6)';
      ctx.lineWidth = 1.5;
      traceBeat(ctx, tpl, tau, cx, cy, scale);
      ctx.restore();
    }

    if (v === 'beat') {
      // Older beats faint, newest crisp; odd beats in rose
      overlay.forEach((b, idx) => {
        const age = (idx + 1) / overlay.length; // 1 = newest
        const newest = idx === overlay.length - 1;
        const alpha = newest ? 0.95 : 0.12 + age * 0.38;
        ctx.strokeStyle = b.odd ? `rgba(251, 113, 133, ${alpha.toFixed(2)})` : `rgba(45, 212, 191, ${alpha.toFixed(2)})`;
        ctx.lineWidth = newest ? 2 : 1.1;
        traceBeat(ctx, b.pts, tau, cx, cy, scale);
      });
    } else if (sweepVals) {
      // Batched recency bands (6 paths instead of hundreds of strokes)
      const n = sweepVals.length;
      const bands = 6;
      const span = (n - sweepTau) / bands;
      for (let bnd = 0; bnd < bands; bnd++) {
        const a = Math.floor(sweepTau + bnd * span);
        const b = Math.min(n - 1, Math.floor(sweepTau + (bnd + 1) * span) + 1);
        const age = (bnd + 1) / bands;
        ctx.strokeStyle = `rgba(45, 212, 191, ${(0.12 + age * 0.8).toFixed(2)})`;
        ctx.lineWidth = 1.1 + age * 1.1;
        ctx.beginPath();
        for (let k = a; k <= b; k++) {
          const x = cx + sweepVals[k] * scale;
          const y = cy - sweepVals[k - sweepTau] * scale;
          if (k === a) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      const hx = cx + sweepVals[n - 1] * scale;
      const hy = cy - sweepVals[n - 1 - sweepTau] * scale;
      ctx.beginPath();
      ctx.arc(hx, hy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fill();
    }

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(plain ? 'signal now →' : 'V(t) →', width - 10, cy - 5);
    ctx.textAlign = 'left';
    ctx.fillText(plain ? '↑ a moment earlier' : '↑ V(t − τ)', cx + 6, 14);
  };

  // ---- Lens-adaptive copy ----
  const cons = stats.consistency;
  const consLabel = isIntuitive ? 'Beat Match' : isFrontier ? 'Loop Fidelity' : 'Template ρ';
  const headerValue = cons === null ? '--' : isIntuitive || isFrontier ? `${Math.round(cons)}` : (cons / 100).toFixed(2);
  const headerUnit = cons === null ? '' : isIntuitive || isFrontier ? '%' : '';

  let coachingPrefix = isIntuitive ? 'Beat Loop' : 'Phase Loop';
  let coachingCue: string;
  let coachingColor = '#2dd4bf';
  if (stats.beats === 0) {
    coachingCue = isIntuitive
      ? 'Sit still for a few seconds. Loops appear one per heartbeat once the chest strap signal is clean.'
      : 'Waiting for R-peaks. Beats are segmented −250…+450 ms around each R wave and drawn once complete.';
  } else if (cons !== null && cons < 85) {
    coachingPrefix = isIntuitive ? 'Loops Scattered' : 'Low Morphology Match';
    coachingColor = '#fb7185';
    coachingCue = isIntuitive
      ? 'Your loops are not lining up. Check strap contact, moisten the electrodes, and stay still.'
      : `Mean template correlation ${(cons / 100).toFixed(2)} over the last ${OVERLAY_BEATS} beats. Likely motion artifact, electrode noise, or ectopy (rose loops).`;
  } else if (!template) {
    coachingPrefix = isIntuitive ? 'Steady Loops' : 'Ready for Template';
    coachingCue = isIntuitive
      ? 'Beats look consistent. Tap "Save my normal" at rest so future loops are compared against your own normal shape.'
      : `Rolling median reference in use. Save a median template from ${TEMPLATE_MIN_BEATS}+ clean beats to score drift against a fixed baseline.`;
  } else {
    coachingPrefix = isIntuitive ? 'Matching Your Normal' : isFrontier ? 'Dipole Orbit Locked' : 'Template Comparison';
    coachingColor = '#fbbf24';
    coachingCue = isIntuitive
      ? 'Teal loops landing on the amber outline means each beat fires the same way as your saved normal.'
      : isFrontier
        ? 'Tight overlap with the amber template indicates a stable depolarization trajectory; slow drift across a session can reflect respiratory axis rotation.'
        : 'Amber dashed = saved median template. Odd beats (ρ < 0.80 or amplitude outside 0.6–1.6×) are drawn in rose.';
  }

  const tplAge = template ? new Date(template.createdAt).toLocaleDateString() : null;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={isIntuitive ? 'Heartbeat Loop Shape' : 'Cardiac Phase Loop (VCG Proxy)'}
      subtitle={isIntuitive ? 'Each heartbeat drawn as a loop' : `Delay Portrait V(t) × V(t − ${tauMs}ms) · ${fs} Hz`}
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
      headerContent={<HeaderStatusReadout label={consLabel} value={headerValue} unit={headerUnit} accentColor="#2dd4bf" />}
      coachingPrefix={coachingPrefix}
      coachingAccentColor={coachingColor}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl
                ariaLabel="Loop view"
                value={view}
                onChange={setView}
                accent="cyan"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'beat' as ViewMode, label: isIntuitive ? 'One per beat' : 'Beat-locked' },
                  { value: 'sweep' as ViewMode, label: isIntuitive ? 'Live' : 'Live sweep' }
                ]}
              />
              <ActionSegmentedControl
                ariaLabel="Embedding delay tau"
                value={tauOption}
                onChange={setTauOption}
                accent="emerald"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'auto' as TauOption, label: isIntuitive ? 'Loop width: auto' : 'τ Auto' },
                  { value: 10 as TauOption, label: '10' },
                  { value: 20 as TauOption, label: '20' },
                  { value: 40 as TauOption, label: '40 ms' }
                ]}
              />
            </>
          }
          right={
            <>
              {template ? (
                <ActionToggleButton
                  active={confirmClear}
                  onClick={handleClearTemplate}
                  icon={confirmClear ? <Check size={11} /> : <Trash2 size={11} />}
                  label={confirmClear ? (isIntuitive ? 'Yes, delete' : 'Confirm Clear') : isIntuitive ? 'Delete my normal' : 'Clear Template'}
                  accent="rose"
                  isDarkMode={isDarkMode}
                  title={isIntuitive ? 'Tap again within 4 seconds to delete your saved normal shape' : 'Two-step: click again within 4 s to delete the saved template'}
                />
              ) : null}
              {confirmClear ? (
                <ActionToggleButton
                  onClick={() => setConfirmClear(false)}
                  icon={<X size={11} />}
                  label="Keep"
                  isDarkMode={isDarkMode}
                />
              ) : (
                <ActionToggleButton
                  active={!!template}
                  onClick={handleSetTemplate}
                  disabled={!canSetTemplate}
                  icon={<Bookmark size={11} />}
                  label={template ? (isIntuitive ? 'Update my normal' : 'Update Template') : isIntuitive ? 'Save my normal' : 'Save Template'}
                  accent="amber"
                  isDarkMode={isDarkMode}
                  title={isIntuitive ? 'Saves the shape of your recent calm beats on this device' : `Median of the last ${TEMPLATE_MIN_BEATS}–12 clean beats, saved on this device`}
                />
              )}
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-64 sm:h-72 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={view === 'beat' ? 20 : 40}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="ECG delay-embedding phase loop, one loop per heartbeat"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Beat Match' : 'Morphology ρ'}
            value={cons === null ? '--' : isIntuitive ? Math.round(cons) : (cons / 100).toFixed(2)}
            unit={cons === null || !isIntuitive ? '' : '%'}
            sublabel={isIntuitive ? (template ? `vs your normal (${tplAge})` : 'vs your recent beats') : template ? `vs template (${tplAge})` : 'vs rolling median'}
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Loop Size' : 'QRS Loop Area'}
            value={stats.area === null ? '--' : stats.area.toFixed(3)}
            unit={isIntuitive ? '' : 'mV²'}
            sublabel={isIntuitive ? 'Size of the main loop' : '±60 ms around R'}
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Loop Openness' : 'Minor/Major Axis'}
            value={stats.openness === null ? '--' : Math.round(stats.openness)}
            unit="%"
            sublabel={isIntuitive ? 'Rounder = more open' : 'QRS loop eigen-ratio'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Odd Beats' : 'Outlier Beats'}
            value={stats.beats ? `${stats.oddCount}/${stats.beats}` : '--'}
            sublabel={isIntuitive ? (stats.hr ? `${Math.round(stats.hr)} beats a minute` : 'beats that look different') : stats.hr ? `${Math.round(stats.hr)} bpm · ${fs} Hz` : `${fs} Hz · τ ${tauMs} ms`}
            accentColor={stats.oddCount > 2 ? '#fb7185' : undefined}
            isDarkMode={isDarkMode}
          />
        </div>

        {diagnostics && <BaselliClosedLoopPanel metrics={diagnostics} />}

        <DualLensPanel
          laymanTitle="The Electrical Loop Shape of Every Single Heartbeat"
          laymanBody="Instead of drawing your ECG as a flat scrolling line, this folds each heartbeat into a loop by plotting the signal against itself a few milliseconds earlier. Healthy, steady beats trace nearly identical loops right on top of each other."
          laymanTakeaway="Intuitive cue: Clean, overlapping teal loops confirm a steady heart spark and good chest-strap contact. Rose loops are beats that look different."
          classicalTitle="Single-Lead Delay Embedding (VCG Proxy)"
          classicalBody="A true vectorcardiogram needs orthogonal leads; with one chest lead we reconstruct a 2D phase portrait by plotting V(t) against V(t − τ). Each beat is segmented around its R peak, baseline-corrected, resampled to 200 Hz and aligned (±20 ms) to a median template; morphology is scored over the QRS ±100 ms so rate-dependent T-wave shifts do not count as odd beats. τ Auto uses the first 1/e crossing of the beat autocorrelation. Correlation, QRS loop area (shoelace) and axis ratio quantify beat-to-beat morphology stability."
          classicalFormula="P(t) = [V(t), V(t − τ)]   ·   A = ½|Σ xₖyₖ₊₁ − xₖ₊₁yₖ|   ·   ρ = corr(beat, template)"
          frontierTitle="Rotational Dipole Orbit"
          frontierBody="Takens-style embedding turns the rhythmic sweep of ventricular excitation into an orbit. A stable attractor shape across beats reflects a repeatable activation sequence; slow, breath-linked rotation of the loop hints at respiratory modulation of the electrical axis."
          frontierCitation="Richter & Schreiber (1998), Phys. Rev. E 58: Phase space embedding of electrocardiograms"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
