import React, { useContext, useEffect, useRef, useState } from 'react';
import { Activity, Pause, Play } from 'lucide-react';
import { DiagnosticsMetrics, TWAMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { QtviReadoutStrip } from './research/ResearchTelemetryStrips';

interface AlternansModuleProps {
  id: string;
  index: number;
  metrics: TWAMetrics;
  diagnostics?: DiagnosticsMetrics;
  isSimulating?: boolean;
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

/** Readouts and plots refresh at most this often, so nothing on screen jitters per beat. */
const REFRESH_MS = 2500;

const TEAL = '#2dd4bf';
const AMBER = '#fbbf24';
const SLATE = '#94a3b8';

const fmt1 = (v: number | undefined) => (Number.isFinite(v) ? (v as number).toFixed(1) : '--');

export const AlternansModule: React.FC<AlternansModuleProps> = ({
  id,
  index,
  metrics,
  diagnostics,
  isSimulating = false,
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

  const [isFrozen, setIsFrozen] = useState(false);
  const [shown, setShown] = useState<TWAMetrics>(metrics);
  const [version, setVersion] = useState(0);
  const latestRef = useRef(metrics);
  latestRef.current = metrics;
  const lastRefreshRef = useRef(0);

  // Calm refresh: take a new snapshot when the state changes or every few seconds
  useEffect(() => {
    if (isFrozen) return;
    const now = Date.now();
    const stateChanged = metrics.status !== shown.status;
    if (stateChanged || now - lastRefreshRef.current >= REFRESH_MS) {
      lastRefreshRef.current = now;
      setShown(metrics);
      setVersion(v => v + 1);
    }
  }, [metrics, isFrozen, shown.status]);

  const handleToggleFreeze = () => {
    if (isFrozen) {
      lastRefreshRef.current = Date.now();
      setShown(latestRef.current);
      setVersion(v => v + 1);
    }
    setIsFrozen(v => !v);
  };

  const status = shown.status ?? 'NO_ECG';
  const tracking = status === 'TRACKING';
  const verdict = tracking ? (shown.verdict ?? 'NONE') : 'NONE';
  const delta = shown.deltaUv ?? 0;
  const noise = shown.noiseUv ?? 0;
  const kScore = shown.kScore ?? 0;
  const tAmp = Math.abs(shown.tAmpUv ?? 0);
  const ratioPct = tAmp > 20 ? (delta / tAmp) * 100 : NaN;
  const rejectPct = Math.round((shown.rejectRate ?? 0) * 100);
  const confidence = shown.confidence ?? 'NONE';
  const tpl = shown.templates;

  const accent = verdict === 'DETECTED' ? AMBER : verdict === 'BELOW_NOISE' ? TEAL : SLATE;

  const verdictLabel = !tracking
    ? status === 'ACQUIRING'
      ? isIntuitive
        ? 'Listening…'
        : 'Acquiring beats'
      : isIntuitive
        ? 'No ECG signal'
        : 'No raw ECG'
    : verdict === 'DETECTED'
      ? isIntuitive
        ? 'Every-other-beat pattern'
        : 'Alternans above noise'
      : verdict === 'BORDERLINE'
        ? isIntuitive
          ? 'Too close to call'
          : 'Borderline (K 2–3)'
        : isIntuitive
          ? 'Steady'
          : 'Below noise floor';

  const confidenceLabel =
    confidence === 'HIGH' ? 'High' : confidence === 'MEDIUM' ? 'Medium' : confidence === 'LOW' ? 'Low' : '--';

  const coachingCue = !tracking
    ? status === 'ACQUIRING'
      ? rejectPct >= 50
        ? isIntuitive
          ? `Many beats are too noisy to use (${rejectPct}%). Sit still, relax your shoulders, and wet the strap.`
          : `Most recent beats are being rejected (${rejectPct}%). Sit still, relax the shoulders, and wet or re-seat the strap electrodes.`
        : isIntuitive
          ? 'Collecting heartbeats. Sit still for about half a minute.'
          : 'Collecting clean beats. Sit still for about half a minute; the first reading needs 12 even and 12 odd beats.'
      : isIntuitive
        ? 'This check needs a Polar H10 chest strap. Basic heart-rate sensors can’t see this part of the heartbeat.'
        : 'This instrument reads the T-wave from raw ECG. Connect a Polar H10 chest strap; pulse-only sensors and RR-only straps cannot measure it.'
    : verdict === 'DETECTED'
      ? isIntuitive
        ? `Your even and odd beats recharge about ${delta.toFixed(0)} µV differently, more than the measurement noise (${noise.toFixed(0)} µV). Check the strap is snug and stay still to confirm it holds. This is a research readout, not a medical test.`
        : `Even–odd ΔV ${delta.toFixed(1)} µV exceeds the ${noise.toFixed(1)} µV noise floor (K ${kScore.toFixed(1)}). Single-lead chest-strap telemetry; confirm it persists at rest before reading anything into it.`
      : verdict === 'BORDERLINE'
        ? `ΔV ${delta.toFixed(1)} µV is only slightly above the ${noise.toFixed(1)} µV noise floor. Stay still and let more beats accumulate.`
        : isIntuitive
          ? `Even and odd beats look the same within measurement noise (${noise.toFixed(0)} µV). Nothing alternating is visible.`
          : `ΔV ${delta.toFixed(1)} µV is not clearly above the ${noise.toFixed(1)} µV noise floor. No alternans is resolvable at this signal quality.`;

  // ---------------------------------------------------------------- canvas

  const drawRef = useRef({ shown, accent, isDarkMode, isIntuitive, tracking, isSimulating });
  drawRef.current = { shown, accent, isDarkMode, isIntuitive, tracking, isSimulating };

  const handleDrawOverlay = ({ ctx, width, height }: CanvasDrawContext) => {
    const { shown: s, accent: color, isDarkMode: dark, isIntuitive: plain } = drawRef.current;
    ctx.clearRect(0, 0, width, height);
    const t = s.templates;
    const ink = dark ? '#e2e8f0' : '#0f172a';
    const dim = dark ? '#94a3b8' : '#475569';
    const grid = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
    ctx.font = '10px monospace';

    if (!t || s.status !== 'TRACKING') {
      ctx.fillStyle = dim;
      ctx.textAlign = 'center';
      ctx.fillText(
        s.status === 'ACQUIRING'
          ? plain ? 'Collecting heartbeats to compare…' : 'Building even and odd T-wave averages…'
          : plain ? 'Waiting for the heartbeat trace' : 'Waiting for raw ECG',
        width / 2,
        height / 2
      );
      return;
    }

    const padL = 44;
    const padR = 14;
    const padT = 20;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const n = t.even.length;
    const endMs = t.startMs + (n - 1) * t.stepMs;

    let lo = 0;
    let hi = 0;
    for (let i = 0; i < n; i++) {
      for (const v of [t.even[i], t.odd[i]]) {
        if (!Number.isFinite(v)) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    const span = Math.max(60, hi - lo);
    lo -= span * 0.12;
    hi += span * 0.12;
    const xOf = (ms: number) => padL + ((ms - t.startMs) / (endMs - t.startMs)) * plotW;
    const yOf = (uv: number) => padT + (1 - (uv - lo) / (hi - lo)) * plotH;

    // Analysis window
    ctx.fillStyle = dark ? 'rgba(148,163,184,0.06)' : 'rgba(15,23,42,0.04)';
    ctx.fillRect(xOf(t.winStartMs), padT, xOf(t.winEndMs) - xOf(t.winStartMs), plotH);

    // Horizontal grid with µV labels, isoelectric line emphasised
    const step = span > 600 ? 200 : span > 300 ? 100 : span > 120 ? 50 : 20;
    ctx.textAlign = 'right';
    for (let g = Math.ceil(lo / step) * step; g <= hi; g += step) {
      ctx.strokeStyle = g === 0 ? (dark ? 'rgba(148,163,184,0.4)' : 'rgba(15,23,42,0.3)') : grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, yOf(g));
      ctx.lineTo(width - padR, yOf(g));
      ctx.stroke();
      ctx.fillStyle = dim;
      ctx.fillText(`${g}`, padL - 5, yOf(g) + 3);
    }

    // Shaded even–odd gap inside the window
    const i0 = Math.round((t.winStartMs - t.startMs) / t.stepMs);
    const i1 = Math.round((t.winEndMs - t.startMs) / t.stepMs);
    ctx.beginPath();
    let started = false;
    for (let i = i0; i <= i1; i++) {
      if (!Number.isFinite(t.even[i]) || !Number.isFinite(t.odd[i])) continue;
      const x = xOf(t.startMs + i * t.stepMs);
      if (!started) {
        ctx.moveTo(x, yOf(t.even[i]));
        started = true;
      } else ctx.lineTo(x, yOf(t.even[i]));
    }
    for (let i = i1; i >= i0; i--) {
      if (!Number.isFinite(t.even[i]) || !Number.isFinite(t.odd[i])) continue;
      ctx.lineTo(xOf(t.startMs + i * t.stepMs), yOf(t.odd[i]));
    }
    if (started) {
      ctx.closePath();
      ctx.fillStyle = `${color}40`;
      ctx.fill();
    }

    const trace = (arr: number[], stroke: string) => {
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(arr[i])) {
          pen = false;
          continue;
        }
        const x = xOf(t.startMs + i * t.stepMs);
        const y = yOf(arr[i]);
        if (!pen) {
          ctx.moveTo(x, y);
          pen = true;
        } else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    };
    trace(t.even, ink);
    trace(t.odd, color);

    // Marker where the even–odd gap is largest
    if (Number.isFinite(s.deltaAtMs)) {
      const i = Math.round(((s.deltaAtMs as number) - t.startMs) / t.stepMs);
      if (Number.isFinite(t.even[i]) && Number.isFinite(t.odd[i])) {
        const x = xOf(s.deltaAtMs as number);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.textAlign = x > width - 110 ? 'right' : 'left';
        ctx.fillText(`${plain ? 'Gap' : 'ΔV'} ${(s.deltaUv ?? 0).toFixed(1)} µV`, x + (x > width - 110 ? -5 : 5), padT + 10);
      }
    }

    // Axis labels
    ctx.fillStyle = dim;
    ctx.textAlign = 'center';
    for (let ms = 100; ms <= endMs && xOf(ms) < width - padR - 110; ms += 100) ctx.fillText(`${ms}`, xOf(ms), height - 8);
    ctx.textAlign = 'right';
    ctx.fillText(plain ? 'ms after the beat' : 'ms after R', width - padR, height - 8);
    ctx.textAlign = 'left';
    ctx.fillText('µV', 6, padT - 7);
    ctx.fillStyle = ink;
    ctx.fillText(`— ${plain ? 'Every 2nd beat' : 'Even beats'} (${t.nEven})`, padL + 4, padT - 7);
    ctx.fillStyle = color;
    ctx.fillText(`— ${plain ? 'The beats between' : 'Odd beats'} (${t.nOdd})`, padL + 132, padT - 7);
  };

  const handleDrawTrend = ({ ctx, width, height }: CanvasDrawContext) => {
    const { shown: s, accent: color, isDarkMode: dark, isIntuitive: plain } = drawRef.current;
    ctx.clearRect(0, 0, width, height);
    const dim = dark ? '#94a3b8' : '#475569';
    const trend = s.trend ?? [];
    ctx.font = '10px monospace';
    ctx.fillStyle = dim;
    if (trend.length < 2) {
      ctx.textAlign = 'center';
      ctx.fillText('Trend appears after the first few readings', width / 2, height / 2 + 3);
      return;
    }
    const padL = 44;
    const padR = 14;
    const padT = 16;
    const padB = 6;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    let top = 10;
    for (const p of trend) top = Math.max(top, p.d, p.n);
    top *= 1.15;
    const slots = 72;
    const xOf = (i: number) => padL + ((slots - trend.length + i) / (slots - 1)) * plotW;
    const yOf = (v: number) => padT + (1 - v / top) * plotH;

    // Noise floor as a filled area, ΔV as a line on top
    ctx.beginPath();
    ctx.moveTo(xOf(0), yOf(0));
    trend.forEach((p, i) => ctx.lineTo(xOf(i), yOf(p.n)));
    ctx.lineTo(xOf(trend.length - 1), yOf(0));
    ctx.closePath();
    ctx.fillStyle = dark ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.12)';
    ctx.fill();

    ctx.beginPath();
    trend.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(p.d)) : ctx.lineTo(xOf(i), yOf(p.d))));
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = dim;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(top)}`, padL - 5, padT + 4);
    ctx.fillText('0', padL - 5, padT + plotH);
    ctx.textAlign = 'left';
    ctx.fillStyle = color;
    ctx.fillText(plain ? '— Even–odd difference' : '— ΔV', padL + 4, 10);
    ctx.fillStyle = dim;
    ctx.fillText(plain ? '■ Measurement noise' : '■ Noise floor', padL + (plain ? 150 : 44), 10);
    ctx.textAlign = 'right';
    ctx.fillText('last 6 min', width - padR, 10);
  };

  const redrawKey = `${version}-${isDarkMode}-${globalLens}`;
  const panelClass = `w-full rounded-xl border overflow-hidden ${
    isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
  }`;
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={isIntuitive ? 'Heartbeat Recovery Steadiness' : 'T-Wave Alternans (TWA)'}
      subtitle={isIntuitive ? `Do your beats recover the same way each time? · ${verdictLabel}` : `Even vs Odd Repolarization · ${verdictLabel}`}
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
        <HeaderStatusReadout
          label={isIntuitive ? 'Gap' : 'ΔV'}
          value={tracking ? delta.toFixed(1) : '--'}
          unit={tracking ? 'µV' : undefined}
          accentColor={accent}
        />
      }
      coachingPrefix={verdictLabel}
      coachingAccentColor={accent}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <span className={`text-[11px] font-mono ${mutedText}`}>
              {isIntuitive
                ? status === 'NO_ECG'
                  ? 'Needs a chest strap heartbeat trace'
                  : `${isSimulating ? 'Demo heartbeat' : 'Live heartbeat'} · ${shown.validBeats ?? 0} of 64 beats · ${rejectPct}% skipped`
                : status === 'NO_ECG'
                ? 'Needs raw ECG (Polar H10)'
                : `${isSimulating ? 'Simulated ECG' : 'Live ECG'} · ${shown.sampleRate || '--'} Hz · ${
                    shown.validBeats ?? 0
                  }/64 beats · ${rejectPct}% rejected`}
            </span>
          }
          right={
            <ActionToggleButton
              active={isFrozen}
              onClick={handleToggleFreeze}
              icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
              label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title={isIntuitive ? 'Pause everything so you can look closely' : 'Hold the whole snapshot (traces, trend and numbers) for inspection'}
            />
          }
        />

        {status === 'NO_ECG' ? (
          <div className={`${panelClass} px-5 py-8 text-center`}>
            <div className={`text-sm font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              {isIntuitive ? 'Needs a chest strap' : 'Needs a raw ECG signal'}
            </div>
            <p className={`mt-2 text-xs leading-relaxed max-w-md mx-auto ${mutedText}`}>
              {isIntuitive
                ? 'This check needs the full electrical heartbeat trace from a Polar H10 chest strap. A camera or a basic heart-rate strap can’t see it, so nothing is shown rather than a guess.'
                : 'T-wave alternans is measured on the ECG waveform itself. Connect a Polar H10 chest strap (130 Hz ECG). Camera pulse, optical sensors and RR-only heart-rate straps do not carry a T-wave, so no value is shown rather than a made-up one.'}
            </p>
          </div>
        ) : (
          <>
            <div className={`${panelClass} h-56`}>
              <CanvasStage
                mode="ondemand"
                redrawKey={redrawKey}
                onDraw={handleDrawOverlay}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel="Averaged even-beat and odd-beat T-waves overlaid, with the difference between them shaded"
              />
            </div>

            {status === 'ACQUIRING' && (
              <div>
                <div className={`flex justify-between text-[11px] font-mono mb-1 ${mutedText}`}>
                  <span>{isIntuitive ? 'Heartbeats collected' : 'Clean beats collected'}</span>
                  <span>{Math.round((shown.progress ?? 0) * 100)}%</span>
                </div>
                <div className={`h-1.5 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className="h-1.5 rounded-full bg-teal-400"
                    style={{ width: `${Math.round((shown.progress ?? 0) * 100)}%`, transition: 'width 1.5s ease' }}
                  />
                </div>
              </div>
            )}

            <div className={`${panelClass} h-20`}>
              <CanvasStage
                mode="ondemand"
                redrawKey={redrawKey}
                onDraw={handleDrawTrend}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel="Slow trend of even-odd T-wave difference against the noise floor"
              />
            </div>
          </>
        )}

        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <MetricReadout
              label="Beat-to-Beat Gap"
              value={tracking ? delta.toFixed(0) : '--'}
              unit={tracking ? 'µV' : undefined}
              sublabel={verdictLabel}
              accentColor={accent}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Background Wobble"
              value={tracking ? noise.toFixed(0) : '--'}
              unit={tracking ? 'µV' : undefined}
              sublabel="Gaps smaller than this don’t count"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Reading Quality"
              value={tracking ? confidenceLabel : '--'}
              sublabel={`${shown.validBeats ?? 0} good beats · ${rejectPct}% skipped`}
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <MetricReadout
              label="Alternans ΔV"
              value={tracking ? fmt1(delta) : '--'}
              unit={tracking ? 'µV' : undefined}
              tooltip="Largest difference between the averaged even-beat and odd-beat T-waves inside the ST-T window, each referenced to its PR isoelectric line. Averages use the last 64 beats with each time point clipped to median ± 3.5 robust SDs."
              sublabel={
                tracking && Number.isFinite(shown.deltaAtMs) ? `Peak at R + ${shown.deltaAtMs} ms` : verdictLabel
              }
              accentColor={accent}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Noise Floor"
              value={tracking ? fmt1(noise) : '--'}
              unit={tracking ? 'µV' : undefined}
              tooltip="What the same ΔV estimator reads when the same beats are split at 0.36–0.47 cycles/beat instead of every other beat. True alternans cannot appear there, so this is the reading produced by noise alone."
              sublabel={tracking ? `K = ${kScore.toFixed(1)} (≥ 3 significant)` : 'Surrogate split'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={isFrontier ? 'Alternans Ratio' : 'MMA ΔV'}
              value={
                tracking
                  ? isFrontier
                    ? Number.isFinite(ratioPct)
                      ? ratioPct.toFixed(1)
                      : '--'
                    : fmt1(shown.mmaUv)
                  : '--'
              }
              unit={tracking ? (isFrontier ? '%' : 'µV') : undefined}
              tooltip={
                isFrontier
                  ? 'ΔV as a share of T-wave amplitude: the size of the period-2 branch split relative to the repolarization wave itself.'
                  : 'Modified Moving Average (Nearing & Verrier): even and odd templates each updated by 1/8 of the new beat difference, step-limited to ±32 µV. Reacts faster than the 64-beat value but carries more noise.'
              }
              sublabel={isFrontier ? `T amplitude ${tAmp.toFixed(0)} µV` : '1/8 update, faster, noisier'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Confidence"
              value={tracking ? confidenceLabel : '--'}
              tooltip="High needs ≥ 48 accepted beats in the window, ≤ 20% rejected and a noise floor ≤ 10 µV. Beats are rejected for an abrupt RR step over 20% (ectopy and its neighbours), R-amplitude or baseline jumps, and outlying ST-T shape."
              sublabel={`${shown.validBeats ?? 0}/64 beats · ${rejectPct}% rejected`}
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {diagnostics && <QtviReadoutStrip metrics={diagnostics} />}

        <DualLensPanel
          classicalTitle="Even vs Odd T-Wave Averaging with a Matched Noise Test"
          classicalBody="R peaks are found in the raw ECG and each beat's ST-T segment is referenced to a line through its own and the next beat's PR isoelectric segment, which removes breathing wander. Beats around an abrupt RR step of more than 20% (ectopy), or with abnormal R amplitude, baseline jumps or outlying shape are excluded but still counted, so the even/odd phase never flips. ΔV is the largest gap between the averaged even and odd T-waves over the last 64 beats. The noise floor is the same calculation with the beats split at 0.36–0.47 cycles/beat, where alternans cannot exist. Single-lead chest-strap telemetry for research and curiosity only; it is not a clinical TWA test."
          classicalFormula="ΔV = max |T̄_even(t) − T̄_odd(t)|,  K = (ΔV − μ_noise) / σ_noise"
          frontierTitle="Period-Doubling Bifurcation in Repolarization"
          frontierBody="In excitable media a steep action-potential restitution curve or unstable calcium cycling splits recovery into two alternating trajectories: an ABAB pattern at exactly 0.5 cycles/beat. The alternans ratio expresses the size of that branch split relative to the T-wave. Because noise always produces some even–odd gap, only a ΔV that stands clear of neighbouring beat frequencies counts as evidence of the bifurcation."
          frontierCitation="Nearing & Verrier (2002) Modified Moving Average; Smith et al. (1988) spectral method"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
