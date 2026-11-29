import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ScanEye, Bookmark, Pause, Play, X } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionRangeControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { reconstructBeatsKamath } from '../../services/beatReconstruction';
import type { DiagnosticsMetrics } from '../../types';
import { HrCorrectionToggleStrip } from './research/ResearchTelemetryStrips';

interface FragmentationLensModuleProps {
  id: string;
  index: number;
  /** Raw beat-to-beat RR intervals (ms). */
  rrIntervals?: number[];
  /** Legacy pipeline PAS, used only when no RR stream is supplied. */
  pas?: number;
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

type WindowMode = '2M' | '5M' | 'ALL';
const WINDOW_MS: Record<WindowMode, number> = { '2M': 120_000, '5M': 300_000, ALL: Infinity };
const MIN_BEATS = 60;
const RING_BEATS = 72;
const TREND_INTERVAL_MS = 10_000;
const TREND_MAX = 180; // 30 min at 10 s
const ARTIFACT_WARN_PCT = 5;
/** Expected PIP for an uncorrelated (white-noise) series: 2/3 of points are turning points. */
const RANDOM_PIP = 66.7;

// Beat classes for the ring
const SEG_DECEL = 1;
const SEG_ACCEL = 2;
const SEG_ALT = 3;
const SEG_FLAT = 0;

export interface HrfMetrics {
  pip: number;
  ials: number;
  pss: number;
  pas: number;
  nBeats: number;
  /** Per-ΔNN class for the most recent beats (SEG_* constants). */
  classes: number[];
}

/**
 * Costa, Davis & Goldberger (2017) heart rate fragmentation indices.
 * ΔNN signs are grouped into monotonic runs (acceleration / deceleration segments).
 * Zero increments count as their own run and break alternation.
 *  - PIP: % of ΔNN that are inflection points (sign change to the next ΔNN)
 *  - IALS: 1 / mean segment length
 *  - PSS: % of ΔNN in segments shorter than 3
 *  - PAS: % of ΔNN in alternation segments (consecutive length-1 segments) spanning ≥ 4 ΔNN
 */
export function computeHrf(nn: number[]): HrfMetrics {
  const n = nn.length;
  const empty: HrfMetrics = { pip: 0, ials: 0, pss: 0, pas: 0, nBeats: n, classes: [] };
  if (n < 5) return empty;

  const sign: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const d = nn[i + 1] - nn[i];
    sign[i] = d > 0 ? 1 : d < 0 ? -1 : 0;
  }
  const m = sign.length;

  // Inflection points
  let inflections = 0;
  for (let i = 0; i < m - 1; i++) {
    if (sign[i] * sign[i + 1] < 0) inflections++;
  }

  // Monotonic runs
  const runLen: number[] = [];
  const runOf: number[] = new Array(m);
  let start = 0;
  for (let i = 1; i <= m; i++) {
    if (i === m || sign[i] !== sign[start] || sign[i] === 0) {
      const len = i - start;
      for (let k = start; k < i; k++) runOf[k] = runLen.length;
      runLen.push(len);
      start = i;
    }
  }

  let shortCount = 0;
  for (let i = 0; i < m; i++) if (runLen[runOf[i]] < 3) shortCount++;

  // Alternation segments: maximal stretches of nonzero length-1 runs with alternating sign
  const inAlt = new Array<boolean>(m).fill(false);
  let altCount = 0;
  let a = 0;
  while (a < m) {
    if (sign[a] === 0 || runLen[runOf[a]] !== 1) {
      a++;
      continue;
    }
    let b = a;
    while (b + 1 < m && sign[b + 1] !== 0 && runLen[runOf[b + 1]] === 1 && sign[b + 1] === -sign[b]) b++;
    const len = b - a + 1;
    if (len >= 4) {
      for (let k = a; k <= b; k++) inAlt[k] = true;
      altCount += len;
    }
    a = b + 1;
  }

  const tail = Math.min(m, RING_BEATS);
  const classes: number[] = [];
  for (let i = m - tail; i < m; i++) {
    classes.push(inAlt[i] ? SEG_ALT : sign[i] > 0 ? SEG_DECEL : sign[i] < 0 ? SEG_ACCEL : SEG_FLAT);
  }

  return {
    pip: (inflections / m) * 100,
    ials: runLen.length > 0 ? runLen.length / m : 0,
    pss: (shortCount / m) * 100,
    pas: (altCount / m) * 100,
    nBeats: n,
    classes
  };
}

function sliceWindow(rr: number[], windowMs: number): number[] {
  if (!isFinite(windowMs)) return rr;
  let acc = 0;
  let i = rr.length - 1;
  for (; i >= 0; i--) {
    acc += rr[i];
    if (acc >= windowMs) break;
  }
  return rr.slice(Math.max(0, i));
}

interface TrendPoint {
  t: number;
  pas: number;
  pip: number;
}

export const FragmentationLensModule: React.FC<FragmentationLensModuleProps> = ({
  id,
  index,
  rrIntervals,
  pas,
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
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';

  const [windowMode, setWindowMode] = useState<WindowMode>('5M');
  const [alertGate, setAlertGate] = useState<number>(25);
  const [baselinePas, setBaselinePas] = useState<number | null>(null);
  const [frozen, setFrozen] = useState<{ metrics: HrfMetrics; artifactPct: number; typeA: number; typeB: number } | null>(null);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const lastTrendRef = useRef(0);

  const rr = rrIntervals ?? [];

  // Recompute strictly downstream of Kamath Type A/B beat reconstruction sanitizer
  const live = useMemo(() => {
    const windowed = sliceWindow(rr, WINDOW_MS[windowMode]);
    const kamath = reconstructBeatsKamath(windowed);
    const metrics = computeHrf(kamath.nnIntervals);
    const artifactPct = Math.max(0, 100 - kamath.validEpochPct);
    return { metrics, artifactPct, typeA: kamath.typeACount, typeB: kamath.typeBCount };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rrIntervals, windowMode]);

  const usingLegacy = rrIntervals === undefined;
  const snapshot = frozen ?? live;
  const m = snapshot.metrics;
  const calibrated = usingLegacy ? true : m.nBeats >= MIN_BEATS;
  const pasValue = usingLegacy ? Math.max(0, Math.min(100, pas || 0)) : m.pas;
  const artifactHeavy = !usingLegacy && snapshot.artifactPct > ARTIFACT_WARN_PCT;
  const costa = diagnostics?.costaHrf;

  // Slow trend sampling (every 10 s, only once calibrated, paused while frozen)
  useEffect(() => {
    if (frozen || !calibrated || !isPowered) return;
    const now = Date.now();
    if (now - lastTrendRef.current < TREND_INTERVAL_MS) return;
    lastTrendRef.current = now;
    setTrend(prev => [...prev, { t: now, pas: pasValue, pip: m.pip }].slice(-TREND_MAX));
  }, [live, frozen, calibrated, isPowered, pasValue, m.pip]);

  const status = !calibrated
    ? { key: 'CAL', label: isIntuitive ? 'Listening…' : `Calibrating · ${m.nBeats}/${MIN_BEATS} beats`, color: '#64748b' }
    : artifactHeavy
      ? { key: 'ART', label: isIntuitive ? 'Signal looks noisy' : 'Possible Artifact', color: '#a78bfa' }
      : pasValue < alertGate * 0.6
        ? { key: 'LOW', label: isIntuitive ? 'Smooth rhythm' : 'Low Fragmentation', color: '#2dd4bf' }
        : pasValue < alertGate
          ? { key: 'MID', label: isIntuitive ? 'Some choppiness' : 'Moderate Fragmentation', color: '#fbbf24' }
          : { key: 'HIGH', label: isIntuitive ? 'Choppy rhythm' : 'High Fragmentation', color: '#f43f5e' };

  const deltaPas = baselinePas !== null && calibrated ? pasValue - baselinePas : null;

  const coachingCue = (() => {
    if (!calibrated) {
      return isIntuitive
        ? `Collecting heartbeats — about ${MIN_BEATS - m.nBeats} more needed before this reading means anything.`
        : `Fragmentation indices need ≥${MIN_BEATS} clean beats in the window; ${m.nBeats} so far.`;
    }
    if (artifactHeavy) {
      return isIntuitive
        ? `About ${snapshot.artifactPct.toFixed(0)}% of beats needed fixing — settle the strap and keep still before trusting this.`
        : `Artifact correction rate ${snapshot.artifactPct.toFixed(1)}% (>${ARTIFACT_WARN_PCT}%). Interpolated beats distort alternation counts; treat PAS as unreliable.`;
    }
    if (deltaPas !== null) {
      const dir = deltaPas <= -3 ? 'smoother' : deltaPas >= 3 ? 'choppier' : 'about the same as';
      return isIntuitive
        ? `Your rhythm is ${dir === 'about the same as' ? 'about the same as' : dir + ' than'} your saved reference.`
        : `PAS ${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)} pts vs ${baselinePas!.toFixed(1)}% reference · PIP ${m.pip.toFixed(0)}%.`;
    }
    if (isIntuitive) {
      return status.key === 'LOW'
        ? 'Your heartbeat speeds up and slows down in smooth waves — that is what a well-regulated rhythm looks like.'
        : status.key === 'MID'
          ? 'Some beats flip back and forth quickly. Usually harmless; it can rise with fatigue or poor contact.'
          : 'Many beats flip back and forth. If contact is good and you are resting, this is worth tracking over days.';
    }
    if (isFrontier) {
      return `Alternation ${pasValue.toFixed(0)}% · inflection density ${m.pip.toFixed(0)}% vs ${RANDOM_PIP}% white-noise limit — lower values preserve multi-beat phase continuity.`;
    }
    return `PAS ${pasValue.toFixed(1)}% · PIP ${m.pip.toFixed(1)}% (random ≈ ${RANDOM_PIP}%) · PSS ${m.pss.toFixed(0)}% · ${m.nBeats} beats.`;
  })();

  // ---------- Canvas: static beat ring ----------
  const ringRef = useRef({ classes: m.classes, pas: pasValue, calibrated, isDarkMode, statusColor: status.color, isIntuitive });
  ringRef.current = { classes: m.classes, pas: pasValue, calibrated, isDarkMode, statusColor: status.color, isIntuitive };

  const drawRing = ({ ctx, width, height }: CanvasDrawContext) => {
    const { classes, pas: p, calibrated: cal, isDarkMode: dark, statusColor, isIntuitive: intu } = ringRef.current;
    ctx.clearRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const r = Math.min(width, height) * 0.36;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    const colors: Record<number, string> = {
      [SEG_DECEL]: dark ? 'rgba(45,212,191,0.85)' : 'rgba(13,148,136,0.85)',
      [SEG_ACCEL]: dark ? 'rgba(56,189,248,0.75)' : 'rgba(2,132,199,0.75)',
      [SEG_ALT]: dark ? 'rgba(244,114,182,0.95)' : 'rgba(219,39,119,0.9)',
      [SEG_FLAT]: dark ? 'rgba(100,116,139,0.6)' : 'rgba(100,116,139,0.6)'
    };

    const step = (Math.PI * 2) / RING_BEATS;
    const offset = RING_BEATS - classes.length;
    for (let i = 0; i < classes.length; i++) {
      const slot = offset + i;
      const a0 = -Math.PI / 2 + slot * step + step * 0.12;
      const a1 = a0 + step * 0.76;
      const cls = classes[i];
      ctx.beginPath();
      ctx.arc(cx, cy, cls === SEG_ALT ? r + 4 : r, a0, a1);
      ctx.strokeStyle = colors[cls];
      ctx.lineWidth = cls === SEG_ALT ? 5 : 3;
      ctx.lineCap = 'butt';
      ctx.stroke();
    }

    // Newest-beat tick at 12 o'clock
    ctx.fillStyle = dark ? 'rgba(248,250,252,0.5)' : 'rgba(15,23,42,0.4)';
    ctx.beginPath();
    ctx.arc(cx, cy - r - 12, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = cal ? statusColor : dark ? '#94a3b8' : '#475569';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(cal ? `${p.toFixed(0)}%` : '—', cx, cy + 4);
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText(intu ? 'CHOPPINESS' : 'PAS', cx, cy + 19);
    ctx.textAlign = 'left';
  };

  // ---------- Canvas: slow trend ----------
  const trendRef = useRef({ trend, alertGate, baselinePas, isDarkMode, isIntuitive });
  trendRef.current = { trend, alertGate, baselinePas, isDarkMode, isIntuitive };

  const drawTrend = ({ ctx, width, height }: CanvasDrawContext) => {
    const { trend: tr, alertGate: gate, baselinePas: base, isDarkMode: dark, isIntuitive: intu } = trendRef.current;
    ctx.clearRect(0, 0, width, height);
    const padL = 28;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const w = width - padL - padR;
    const h = height - padT - padB;
    const yMax = 80;
    const y = (v: number) => padT + h - (Math.min(yMax, Math.max(0, v)) / yMax) * h;

    ctx.font = '9px monospace';
    ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.1)' : 'rgba(15,23,42,0.07)';
    ctx.lineWidth = 1;
    [0, 20, 40, 60, 80].forEach(v => {
      ctx.beginPath();
      ctx.moveTo(padL, y(v));
      ctx.lineTo(padL + w, y(v));
      ctx.stroke();
      ctx.fillText(`${v}`, 4, y(v) + 3);
    });

    if (base !== null) {
      ctx.fillStyle = dark ? 'rgba(251,191,36,0.12)' : 'rgba(217,119,6,0.12)';
      ctx.fillRect(padL, y(base + 3), w, y(base - 3) - y(base + 3));
    }

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = dark ? 'rgba(244,63,94,0.55)' : 'rgba(225,29,72,0.5)';
    ctx.beginPath();
    ctx.moveTo(padL, y(gate));
    ctx.lineTo(padL + w, y(gate));
    ctx.stroke();
    ctx.restore();

    if (tr.length < 2) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(intu ? 'Your trend shows up here, adding a point every 10 seconds' : 'Trend fills in every 10 s once calibrated', padL + w / 2, padT + h / 2);
      ctx.textAlign = 'left';
      return;
    }

    const x = (i: number) => padL + (i / (TREND_MAX - 1)) * w;
    const plot = (key: 'pas' | 'pip', color: string, lw: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      tr.forEach((pt, i) => {
        const px = x(i);
        const py = y(pt[key]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    };
    plot('pip', dark ? 'rgba(148,163,184,0.55)' : 'rgba(71,85,105,0.5)', 1);
    plot('pas', dark ? '#f472b6' : '#db2777', 1.8);
  };

  const ringKey = `${m.nBeats}-${m.classes.length}-${pasValue.toFixed(2)}-${calibrated}-${isDarkMode}-${status.color}-${globalLens}`;
  const trendKey = `${trend.length}-${trend[trend.length - 1]?.t ?? 0}-${alertGate}-${baselinePas}-${isDarkMode}-${isIntuitive}`;

  const labels = isIntuitive
    ? { pas: 'Choppiness', pip: 'Direction Flips', pss: 'Short Swings', ials: 'Swing Shortness' }
    : { pas: 'PAS', pip: 'PIP', pss: 'PSS', ials: 'IALS' };

  const show = (v: number, digits = 1) => (calibrated ? v.toFixed(digits) : '—');

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Choppy Heartbeat Check', empirical: 'Heart Rate Fragmentation Lens' }}
      subtitle={
        isIntuitive
          ? `Smooth waves or flip-flopping beats? · ${status.label}${frozen ? ' · Paused' : ''}`
          : `Costa HRF · ${status.label}${frozen ? ' · Frozen' : ''}`
      }
      icon={<ScanEye className="w-4 h-4 text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'Choppy' : 'PAS'}
          value={calibrated ? pasValue.toFixed(0) : '—'}
          unit={calibrated ? '%' : ''}
          accentColor={status.color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={isIntuitive ? 'Rhythm' : 'HRF'}
      coachingAccentColor={status.color}
      haloAccentHex={status.color}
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
            <ActionSegmentedControl<WindowMode>
              ariaLabel={isIntuitive ? 'How much time to look at' : 'Fragmentation analysis window'}
              options={[
                { value: '2M', label: '2 min' },
                { value: '5M', label: '5 min' },
                { value: 'ALL', label: isIntuitive ? 'Everything' : 'Full' }
              ]}
              value={windowMode}
              onChange={setWindowMode}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionRangeControl
                label={isIntuitive ? 'Alert at' : 'Gate'}
                value={alertGate}
                min={10}
                max={50}
                step={5}
                valueLabel={`${alertGate}%`}
                onChange={setAlertGate}
                accent="rose"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={baselinePas !== null}
                onClick={() => setBaselinePas(prev => (prev !== null ? null : calibrated ? pasValue : null))}
                icon={baselinePas !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={baselinePas !== null ? (isIntuitive ? 'Forget mark' : 'Clear Ref') : isIntuitive ? 'Mark this as my normal' : 'Anchor'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={frozen !== null}
                onClick={() => setFrozen(prev => (prev !== null ? null : live))}
                icon={frozen !== null ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozen !== null ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div
            className={`relative w-full h-52 rounded-xl border overflow-hidden ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <CanvasStage
              mode="ondemand"
              redrawKey={ringKey}
              onDraw={drawRing}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Your latest heartbeats, coloured by slowing, speeding or flip-flopping' : 'Ring of the most recent beats coloured by acceleration, deceleration or alternation'}
            />
            <div
              className={`absolute bottom-1.5 left-2 right-2 flex justify-center gap-3 text-[10px] font-mono ${
                isDarkMode ? 'text-slate-400' : 'text-slate-600'
              }`}
            >
              <span><span className="inline-block w-2 h-2 rounded-sm bg-teal-400 mr-1" />{isIntuitive ? 'slowing' : 'decel'}</span>
              <span><span className="inline-block w-2 h-2 rounded-sm bg-sky-400 mr-1" />{isIntuitive ? 'speeding' : 'accel'}</span>
              <span><span className="inline-block w-2 h-2 rounded-sm bg-pink-400 mr-1" />{isIntuitive ? 'flip-flop' : 'alternation ≥4'}</span>
            </div>
          </div>
          <div
            className={`w-full h-52 rounded-xl border overflow-hidden flex flex-col ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className={`px-2.5 pt-1.5 text-[10px] font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              {isIntuitive
                ? `Choppiness over time (pink) · dashed = alert line${baselinePas !== null ? ' · band = your normal' : ''}`
                : `PAS (pink) · PIP (grey) · 30 min · gate dashed${baselinePas !== null ? ' · ref band' : ''}`}
            </div>
            <div className="flex-1 min-h-0">
              <CanvasStage
                mode="ondemand"
                redrawKey={trendKey}
                onDraw={drawTrend}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel={isIntuitive ? 'Choppiness over time' : 'Slow fragmentation trend'}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={labels.pas}
            value={show(pasValue)}
            unit={calibrated ? '%' : ''}
            sublabel={
              deltaPas !== null
                ? isIntuitive
                  ? `${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)} vs your normal`
                  : `Δ ${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)} vs ref`
                : isIntuitive
                  ? 'beats in flip-flop runs'
                  : 'ΔNN in alt. runs ≥4'
            }
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.pip}
            value={show(m.pip)}
            unit={calibrated ? '%' : ''}
            sublabel={isIntuitive ? 'pure chance would be about 67%' : `inflections · random ${RANDOM_PIP}%`}
            accentColor="#94a3b8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.pss}
            value={show(m.pss, 0)}
            unit={calibrated ? '%' : ''}
            sublabel={isIntuitive ? 'swings under 3 beats' : 'ΔNN in segments <3'}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.ials}
            value={show(m.ials, 2)}
            sublabel={
              isIntuitive
                ? `${m.nBeats} beats · Kamath A:${snapshot.typeA} B:${snapshot.typeB}`
                : `${m.nBeats} NN · Kamath Type A:${snapshot.typeA} B:${snapshot.typeB}`
            }
            accentColor={artifactHeavy ? '#a78bfa' : '#2dd4bf'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* HRF vs RMSSD Paradox Warning & HR-Corrected HRV Toggle */}
        {costa?.paradoxFlag && (
          <div className="p-2.5 rounded border border-rose-500/50 bg-rose-500/10 text-xs font-mono text-rose-400">
            ⚠ {costa.paradoxReason}
          </div>
        )}
        {diagnostics && <HrCorrectionToggleStrip metrics={diagnostics} compact />}

        <DualLensPanel
          laymanTitle="Smooth waves vs. flip-flopping"
          laymanBody="A healthy resting heartbeat speeds up and slows down in smooth waves that follow your breath. Fragmentation means the beat flips faster-slower-faster-slower from one beat to the next. That can look like high variability on other meters, but it is not the good kind."
          laymanTakeaway="Lower choppiness at rest is better. Noisy contact or movement can fake it, so check the 'fixed' count first."
          classicalTitle="Costa Heart Rate Fragmentation (HRF)"
          classicalBody="HRF separates vagally mediated multi-beat respiratory oscillation from non-vagal beat-to-beat alternation. PIP is the share of inflection points, IALS the inverse mean length of acceleration/deceleration segments, PSS the share of ΔNN in short segments, and PAS the share in alternation runs of ≥4. An uncorrelated series gives PIP ≈ 66.7%. Fragmentation rises with age and has been linked to cardiovascular risk; it inflates RMSSD and HF power, so read those alongside it."
          classicalFormula="PAS = 100 · (ΔNN in alternation segments of length ≥ 4) / N(ΔNN)"
          frontierTitle="Coherent Wavefront Continuity"
          frontierBody="Fluent beat-to-beat continuity preserves clean phase propagation along the cardiac cycle. Alternation acts like high-frequency phase noise that fractures lower-frequency cardiorespiratory coherence; the gap between PIP and the 66.7% white-noise limit is a rough measure of how much structured, multi-beat order remains."
          frontierCitation="Costa, Davis & Goldberger (2017) Frontiers in Physiology 8:255 — Heart Rate Fragmentation"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
