import React, { useContext, useEffect, useRef, useState } from 'react';
import { Layers, Pause, Play } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  STRATUM_ORDER,
  StratumKey,
  StrataFrame,
  SignalQuality,
  EcgPoint,
  analyzeStrata,
  assessQuality,
  emgIndex,
  formatHz,
  reconstructStratum,
  smoothShares
} from '../../services/chronoStrata';
import type { DiagnosticsMetrics } from '../../types';
import { ChronobiologySuitePanel } from './research/ChronobiologySuitePanel';

interface ChronoStrataModuleProps {
  id: string;
  index: number;
  ecgBuffer: React.MutableRefObject<EcgPoint[]>;
  metrics?: DiagnosticsMetrics;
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

type ViewMode = 'STACK' | 'SCALOGRAM';
type Focus = 'ALL' | StratumKey;
type Shares = Record<StratumKey, number>;

const TICK_MS = 1000; // calm 1 Hz update cadence
const HISTORY_LEN = 60; // 60 s trend

const COLORS: Record<StratumKey, { stroke: string; fillDark: string; fillLight: string; heat: [number, number, number] }> = {
  SURFACE: { stroke: '#94a3b8', fillDark: 'rgba(148,163,184,0.55)', fillLight: 'rgba(100,116,139,0.45)', heat: [148, 163, 184] },
  QRS: { stroke: '#fb923c', fillDark: 'rgba(251,146,60,0.55)', fillLight: 'rgba(234,88,12,0.45)', heat: [251, 146, 60] },
  SLOPE: { stroke: '#a78bfa', fillDark: 'rgba(167,139,250,0.5)', fillLight: 'rgba(124,58,237,0.4)', heat: [167, 139, 250] },
  SLOW: { stroke: '#38bdf8', fillDark: 'rgba(56,189,248,0.5)', fillLight: 'rgba(2,132,199,0.4)', heat: [56, 189, 248] }
};

const LABELS: Record<ScienceLens, Record<StratumKey, string>> = {
  INTUITIVE: { SURFACE: 'Muscle buzz', QRS: 'Heartbeat spike', SLOPE: 'Beat shape', SLOW: 'Slow drift' },
  CLASSICAL: { SURFACE: 'Surface / EMG', QRS: 'QRS core', SLOPE: 'QRS–T slope', SLOW: 'T/P + baseline' },
  FRONTIER: { SURFACE: 'Surface stratum', QRS: 'Depolarization stratum', SLOPE: 'Repolarization stratum', SLOW: 'Deep tide stratum' }
};

const pct = (x: number) => `${(x * 100).toFixed(0)}`;

const coachingFor = (q: SignalQuality, lens: ScienceLens, s: Shares | null, focus: Focus, labels: Record<StratumKey, string>): string => {
  if (q === 'NO_ECG') {
    return lens === 'INTUITIVE'
      ? 'Waiting for your heartbeat trace. Connect a Polar H10 chest strap or turn on demo mode. Basic heart-rate straps don’t send it.'
      : 'Awaiting raw ECG samples (Polar H10 PMD stream or simulator). HR-only BLE profiles carry no waveform to decompose.';
  }
  if (q === 'FLAT')
    return lens === 'INTUITIVE'
      ? 'The line is flat. Wet the strap and make sure it touches your skin.'
      : 'ECG is flat. Check that the strap electrodes are moistened and in skin contact.';
  if (!s) return '';
  if (focus !== 'ALL') {
    return lens === 'INTUITIVE'
      ? `Showing only the ${labels[focus].toLowerCase()} layer (${pct(s[focus])}% of the signal).`
      : `Isolating ${labels[focus]} (${pct(s[focus])}% of signal energy). The scalogram overlay shows only this layer rebuilt from its own wavelet coefficients.`;
  }
  if (q === 'MUSCLE') {
    return lens === 'INTUITIVE'
      ? `Muscle buzz is high (${pct(s.SURFACE)}%). Drop your shoulders, unclench your jaw, and let your chest go soft.`
      : `Surface band carries ${pct(s.SURFACE)}% of energy, consistent with pectoral EMG contamination. Relax the chest wall for a cleaner QRS core.`;
  }
  if (q === 'MOTION') {
    return lens === 'INTUITIVE'
      ? `Slow drift dominates (${pct(s.SLOW)}%). Sit still and check the strap is snug; movement or a loose strap rocks the baseline.`
      : `Low-frequency stratum holds ${pct(s.SLOW)}% of energy, typical of baseline wander from motion or electrode shift.`;
  }
  return lens === 'INTUITIVE'
    ? `Clean signal. Your heartbeat spike (${pct(s.QRS)}%) stands out clearly over quiet muscle buzz.`
    : lens === 'FRONTIER'
      ? `Coherent stratification: depolarization (${pct(s.QRS)}%) and repolarization (${pct(s.SLOPE)}%) layers sit cleanly above a quiet surface.`
      : `Clean multiresolution profile: QRS core ${pct(s.QRS)}%, slope ${pct(s.SLOPE)}%, baseline ${pct(s.SLOW)}%, surface ${pct(s.SURFACE)}%.`;
};

export const ChronoStrataModule: React.FC<ChronoStrataModuleProps> = ({
  id,
  index,
  ecgBuffer,
  metrics,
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
  const labels = LABELS[globalLens] ?? LABELS.CLASSICAL;

  const [suiteTab, setSuiteTab] = useState<'HAAR' | 'CHRONO_24H'>('HAAR');
  const [view, setView] = useState<ViewMode>('STACK');
  const [focus, setFocus] = useState<Focus>('ALL');
  const [frozen, setFrozen] = useState(false);
  const [frame, setFrame] = useState<StrataFrame | null>(null);
  const [shares, setShares] = useState<Shares | null>(null);
  const [tickId, setTickId] = useState(0);

  const historyRef = useRef<Shares[]>([]);
  const sharesRef = useRef<Shares | null>(null);
  const lastTickRef = useRef<number>(0);
  const heatMaxRef = useRef<number[]>([]);

  useEffect(() => {
    if (!isPowered || isMinimized || frozen) return;
    const run = () => {
      const f = analyzeStrata(ecgBuffer.current || []);
      const now = performance.now();
      const dt = lastTickRef.current ? (now - lastTickRef.current) / 1000 : TICK_MS / 1000;
      lastTickRef.current = now;
      if (!f || !(f.totalRms > 1e-6)) {
        setFrame(f);
        return;
      }
      const sm = smoothShares(sharesRef.current, f.share, dt, 4);
      sharesRef.current = sm;
      const h = historyRef.current;
      h.push(sm);
      if (h.length > HISTORY_LEN) h.splice(0, h.length - HISTORY_LEN);
      setFrame(f);
      setShares(sm);
      setTickId(t => t + 1);
    };
    run();
    const iv = setInterval(run, TICK_MS);
    return () => clearInterval(iv);
  }, [isPowered, isMinimized, frozen, ecgBuffer]);

  const quality = assessQuality(frame, shares);
  const emg = emgIndex(shares, !!frame?.surfaceObservable);
  const hasData = !!frame && !!shares && quality !== 'NO_ECG' && quality !== 'FLAT';

  const plain = globalLens === 'INTUITIVE';
  const drawRef = useRef({ frame, shares, view, focus, isDarkMode, labels, plain });
  drawRef.current = { frame, shares, view, focus, isDarkMode, labels, plain };

  const drawStack = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const { focus: fc, isDarkMode: dark } = drawRef.current;
    const hist = historyRef.current;
    const padL = 6;
    const padR = 6;
    const padT = 8;
    const padB = 16;
    const w = width - padL - padR;
    const h = height - padT - padB;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.15)';
    ctx.lineWidth = 1;
    for (const g of [0.25, 0.5, 0.75]) {
      const y = padT + h * g;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + w, y);
      ctx.stroke();
    }
    ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
    ctx.font = '9px monospace';
    ctx.fillText(drawRef.current.plain ? '1 min ago' : '−60 s', padL, height - 4);
    ctx.textAlign = 'right';
    ctx.fillText('now', padL + w, height - 4);
    ctx.textAlign = 'left';

    if (hist.length < 2) return;
    const xAt = (k: number) => padL + (w * (k + HISTORY_LEN - hist.length)) / (HISTORY_LEN - 1);

    // Stack bottom → top: SLOW, SLOPE, QRS, SURFACE
    const order: StratumKey[] = ['SLOW', 'SLOPE', 'QRS', 'SURFACE'];
    const base = new Array(hist.length).fill(0);
    for (const key of order) {
      const top = hist.map((s, k) => base[k] + s[key]);
      ctx.beginPath();
      for (let k = 0; k < hist.length; k++) {
        const x = xAt(k);
        const y = padT + h * (1 - top[k]);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let k = hist.length - 1; k >= 0; k--) ctx.lineTo(xAt(k), padT + h * (1 - base[k]));
      ctx.closePath();
      ctx.globalAlpha = fc === 'ALL' || fc === key ? 1 : 0.18;
      ctx.fillStyle = dark ? COLORS[key].fillDark : COLORS[key].fillLight;
      ctx.fill();
      ctx.globalAlpha = 1;
      for (let k = 0; k < hist.length; k++) base[k] = top[k];
    }
  };

  const drawScalogram = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const { frame: f, focus: fc, isDarkMode: dark, labels: lb } = drawRef.current;
    if (!f) return;
    const levels = f.levels;
    const heatH = height * 0.58;
    const traceTop = heatH + 8;
    const traceH = height - traceTop - 4;
    const rowH = heatH / levels.length;

    if (heatMaxRef.current.length !== levels.length) heatMaxRef.current = levels.map(() => 0);

    levels.forEach((lv, r) => {
      const c = lv.coeffs;
      let mx = 0;
      for (let k = 0; k < c.length; k++) mx = Math.max(mx, Math.abs(c[k]));
      // Smoothed per-row normalisation so brightness never jumps between updates.
      const prev = heatMaxRef.current[r];
      const ref = prev > 0 ? prev + 0.25 * (mx - prev) : mx;
      heatMaxRef.current[r] = ref;
      const norm = ref > 0 ? ref : 1;
      const [cr, cg, cb] = COLORS[lv.stratum].heat;
      const dim = fc === 'ALL' || fc === lv.stratum ? 1 : 0.2;
      const cellW = width / c.length;
      for (let k = 0; k < c.length; k++) {
        const m = Math.min(1, Math.abs(c[k]) / norm);
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${(0.06 + 0.84 * Math.sqrt(m)) * dim})`;
        ctx.fillRect(k * cellW, r * rowH, Math.ceil(cellW) + 0.5, rowH - 1);
      }
      ctx.fillStyle = dark ? 'rgba(226,232,240,0.85)' : 'rgba(15,23,42,0.8)';
      ctx.font = '9px monospace';
      ctx.fillText(drawRef.current.plain ? `${drawRef.current.labels[lv.stratum]}` : `${lv.name} ${formatHz([lv.loHz, lv.hiHz])}`, 4, r * rowH + Math.min(rowH - 3, 11));
    });

    // Raw ECG window (faint) + isolated stratum reconstruction
    const sig = f.signal;
    let amp = 0;
    for (let k = 0; k < sig.length; k++) amp = Math.max(amp, Math.abs(sig[k]));
    amp = amp || 1;
    const mid = traceTop + traceH / 2;
    const plot = (arr: Float32Array, color: string, lw: number) => {
      ctx.beginPath();
      for (let k = 0; k < arr.length; k++) {
        const x = (k / (arr.length - 1)) * width;
        const y = mid - (arr[k] / amp) * (traceH / 2) * 0.92;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    plot(sig, dark ? 'rgba(148,163,184,0.35)' : 'rgba(100,116,139,0.4)', 1);
    if (fc !== 'ALL') {
      plot(reconstructStratum(f, fc), COLORS[fc].stroke, 1.6);
      ctx.fillStyle = COLORS[fc].stroke;
      ctx.font = '9px monospace';
      ctx.fillText(drawRef.current.plain ? `${lb[fc]} on its own` : `${lb[fc]} rebuilt`, 4, traceTop + 10);
    } else {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '9px monospace';
      ctx.fillText(drawRef.current.plain ? `Last ${f.windowSec.toFixed(0)} seconds of heartbeat` : `ECG window · ${f.windowSec.toFixed(1)} s`, 4, traceTop + 10);
    }
  };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    ctx.clearRect(0, 0, width, height);
    if (drawRef.current.view === 'STACK') drawStack(ctx, width, height);
    else drawScalogram(ctx, width, height);
  };

  const coachingCue = coachingFor(quality, globalLens, shares, focus, labels);
  const headerValue = shares ? pct(shares.QRS) : '—';

  const qualityLabel: Record<SignalQuality, string> =
    globalLens === 'INTUITIVE'
      ? { NO_ECG: 'Waiting', FLAT: 'No contact', CLEAN: 'Clean', MUSCLE: 'Tense', MOTION: 'Moving' }
      : { NO_ECG: 'No ECG', FLAT: 'Flatline', CLEAN: 'Clean', MUSCLE: 'EMG noise', MOTION: 'Baseline wander' };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Heartbeat Layers' : 'Chrono-Strata (Wavelet Layers)'}
      subtitle={plain ? `Your heartbeat split into fast and slow layers${frozen ? ' · Paused' : ''}` : `Haar multiresolution ECG decomposition${frame ? ` · ${frame.fs.toFixed(0)} Hz` : ''}${frozen ? ' · Frozen' : ''}`}
      icon={<Layers className="w-4 h-4 text-sky-400" />}
      headerContent={
        <HeaderStatusReadout
          label={globalLens === 'INTUITIVE' ? 'Beat spike' : 'QRS core'}
          value={headerValue}
          unit="%"
          accentColor="#fb923c"
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={qualityLabel[quality]}
      coachingAccentColor="#38bdf8"
      haloAccentHex="#38bdf8"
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ActionSegmentedControl<'HAAR' | 'CHRONO_24H'>
            ariaLabel="Chrono-Strata analysis mode"
            options={[
              { value: 'HAAR', label: 'ECG Haar Strata (4s)' },
              { value: 'CHRONO_24H', label: '24h Chronobiology (Cosinor · CUSUM · CSA · CWT)' }
            ]}
            value={suiteTab}
            onChange={setSuiteTab}
            accent="cyan"
            isDarkMode={isDarkMode}
          />
        </div>

        {suiteTab === 'CHRONO_24H' ? (
          <ChronobiologySuitePanel metrics={metrics ?? ({} as DiagnosticsMetrics)} />
        ) : (
        <>
        <ModuleActionStrip
          left={
            <ActionSegmentedControl<ViewMode>
              ariaLabel="Strata view"
              options={[
                { value: 'STACK', label: plain ? 'Layers over time' : 'Strata Stack' },
                { value: 'SCALOGRAM', label: plain ? 'Heat map' : 'Scalogram' }
              ]}
              value={view}
              onChange={setView}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <ActionToggleButton
              active={frozen}
              onClick={() => setFrozen(f => !f)}
              icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              label={frozen ? 'Resume' : plain ? 'Pause' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          }
        />

        <ActionSegmentedControl<Focus>
          ariaLabel="Isolate a stratum"
          options={[
            { value: 'ALL', label: 'All' },
            ...STRATUM_ORDER.map(k => ({ value: k as Focus, label: labels[k] }))
          ]}
          value={focus}
          onChange={setFocus}
          accent="cyan"
          isDarkMode={isDarkMode}
        />

        <div
          className={`relative w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          {hasData ? (
            <CanvasStage
              mode="ondemand"
              redrawKey={`${tickId}-${view}-${focus}-${isDarkMode}-${globalLens}`}
              onDraw={handleDraw}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={view === 'STACK' ? '60 second stacked wavelet stratum energy shares' : 'Wavelet scalogram of the current ECG window'}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs font-mono text-slate-500">
              {quality === 'FLAT'
                ? plain ? 'The line is flat. Check the strap touches your skin.' : 'ECG flatline: check electrode contact.'
                : plain ? 'Waiting for the heartbeat trace from a Polar H10 chest strap (or demo mode).' : 'Awaiting raw ECG (Polar H10 or simulator). Heart-rate-only straps send no waveform.'}
            </div>
          )}
        </div>

        {/* Relative band share bar (smoothed, slow transitions) */}
        <div className={`w-full h-2 rounded-full overflow-hidden flex ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
          {STRATUM_ORDER.map(k => (
            <div
              key={k}
              style={{ width: `${shares ? shares[k] * 100 : 0}%`, backgroundColor: COLORS[k].stroke }}
              className="transition-all duration-700"
            />
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          {STRATUM_ORDER.map(k => {
            const unobservable = k === 'SURFACE' && frame && !frame.surfaceObservable;
            return (
              <MetricReadout
                key={k}
                label={labels[k]}
                value={!shares || unobservable ? '—' : pct(shares[k])}
                unit={!shares || unobservable ? undefined : '%'}
                sublabel={plain ? (unobservable ? 'Not visible with this sensor' : 'share of the signal') : unobservable ? `Needs ≥ 55 Hz sampling` : formatHz(frame?.bandHz[k] ?? null)}
                accentColor={COLORS[k].stroke}
                isDarkMode={isDarkMode}
                onClick={() => setFocus(prev => (prev === k ? 'ALL' : k))}
              />
            );
          })}
          <MetricReadout
            label={globalLens === 'INTUITIVE' ? 'Muscle noise' : 'EMG index'}
            value={emg === null ? '—' : emg.toFixed(0)}
            unit={emg === null ? undefined : '/100'}
            sublabel={globalLens === 'INTUITIVE' ? 'Lower is cleaner' : 'Surface ÷ (Surface + QRS)'}
            accentColor="#94a3b8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={plain ? 'Looking at' : 'Window'}
            value={frame ? frame.windowSec.toFixed(1) : '—'}
            unit={frame ? 's' : undefined}
            sublabel={plain ? (frame ? 'of your latest heartbeat' : 'No signal yet') : frame ? `${frame.levels.length - 1} levels · ${frame.fs.toFixed(0)} Hz` : 'No stream'}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Haar Discrete Wavelet Transform: Multiresolution Filter Bank"
          classicalBody="The last ~4 s of mean-removed ECG is split by an orthonormal Haar DWT into octave bands whose edges follow the measured sample rate (D1 ≈ fs/4–fs/2, each level halving). Levels are grouped by centre frequency: Surface ≥ 20 Hz (skeletal EMG), QRS core 7–20 Hz, QRS–T slope 2.5–7 Hz, and the final approximation (T/P waves and baseline wander). Shares are energy fractions (Parseval), smoothed with a 4 s time constant and updated once per second."
          classicalFormula="E_j = Σ_k d_j[k]²   ·   share_j = E_j / Σ E   ·   band_j ≈ [fs/2^(j+1), fs/2^j]"
          frontierTitle="Nested Temporal Strata"
          frontierBody="The ECG is one signal carrying several clocks at once: millisecond depolarization fronts, slower repolarization arcs, and breath-paced baseline tides. Seeing them as separate strata shows how a quiet body lets the fast cardiac layer stand out cleanly above the surface noise."
          frontierCitation="Mallat (1989) A Theory for Multiresolution Signal Decomposition; Addison (2005) Wavelet transforms and the ECG"
          isDarkMode={isDarkMode}
        />
        </>
        )}
      </div>
    </ModuleWrapper>
  );
};
