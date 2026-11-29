import React, { useContext, useEffect, useRef, useState } from 'react';
import { Waves, Bookmark, Layers, Pause, Play, X, Wind } from 'lucide-react';
import { CarrierWaveMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

interface CarrierWaveModuleProps {
  id: string;
  index: number;
  metrics: CarrierWaveMetrics;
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

const safe = (n: number | undefined, fb = 0) =>
  typeof n === 'number' && Number.isFinite(n) ? n : fb;

const STORAGE_KEY = 'heart.carrier.prefs.v1';

interface CarrierPrefs {
  showCorridor: boolean;
  showEdr: boolean;
  baselineMv: number | null;
}

const loadPrefs = (): CarrierPrefs => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        showCorridor: p.showCorridor !== false,
        showEdr: p.showEdr !== false,
        baselineMv: typeof p.baselineMv === 'number' && p.baselineMv > 0 ? p.baselineMv : null
      };
    }
  } catch {
    /* storage unavailable */
  }
  return { showCorridor: true, showEdr: true, baselineMv: null };
};

/** Least-squares sinusoid at fHz through (t, v); returns evaluator around the mean. */
const fitSine = (t: number[], v: number[], fHz: number) => {
  const n = v.length;
  const mu = v.reduce((a, b) => a + b, 0) / n;
  const w = 2 * Math.PI * fHz;
  let c = 0;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const ph = w * (t[i] / 1000);
    c += (v[i] - mu) * Math.cos(ph);
    s += (v[i] - mu) * Math.sin(ph);
  }
  c = (2 * c) / n;
  s = (2 * s) / n;
  return (tm: number) => mu + c * Math.cos(w * (tm / 1000)) + s * Math.sin(w * (tm / 1000));
};

const STATE_COLOR: Record<string, string> = {
  BUFFERING: '#94a3b8',
  LOCKED: '#2dd4bf',
  JITTER: '#fbbf24',
  FRACTURED: '#f43f5e'
};

export const CarrierWaveModule: React.FC<CarrierWaveModuleProps> = ({
  id,
  index,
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
  const lens = globalLens;
  const isIntuitive = lens === 'INTUITIVE';
  const isFrontier = lens === 'FRONTIER';

  const [prefs, setPrefs] = useState<CarrierPrefs>(loadPrefs);
  const [frozenMetrics, setFrozenMetrics] = useState<CarrierWaveMetrics | null>(null);
  const { showCorridor, showEdr, baselineMv } = prefs;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      /* storage unavailable */
    }
  }, [prefs]);

  const activeMetrics = frozenMetrics || metrics;
  const buffering = activeMetrics.status === 'BUFFERING' || activeMetrics.state === 'BUFFERING';
  const integrity = safe(activeMetrics.integrity_score);
  const amplitude = safe(activeMetrics.amplitude_mv);
  const settledAmp = safe(activeMetrics.settledAmp_mv, amplitude);
  const settledBeats = safe(activeMetrics.settledBeats);
  const jitter = safe(activeMetrics.jitter_percent);
  const edrBpm = safe(activeMetrics.edrBpm);
  const modIndex = safe(activeMetrics.modulationIndex);
  const coupling = safe(activeMetrics.rsaCoupling);
  const phaseLag = safe(activeMetrics.rsaPhaseLagDeg);
  const ectopics = safe(activeMetrics.ectopicCount);
  const envelope = activeMetrics.envelopeBuffer || [];
  const envTimes = activeMetrics.envelopeTimes || [];
  const accent = buffering ? STATE_COLOR.BUFFERING : STATE_COLOR[activeMetrics.state] || '#f43f5e';

  const drawRef = useRef({
    envelope,
    envTimes,
    edrBpm,
    modIndex,
    coupling,
    accent,
    showCorridor,
    showEdr,
    baselineMv,
    isDarkMode,
    isIntuitive
  });
  drawRef.current = {
    envelope,
    envTimes,
    edrBpm,
    modIndex,
    coupling,
    accent,
    showCorridor,
    showEdr,
    baselineMv,
    isDarkMode,
    isIntuitive
  };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const d = drawRef.current;
    const dark = d.isDarkMode;
    ctx.clearRect(0, 0, width, height);

    const gaugeW = width >= 420 ? 96 : 0;
    const padL = 38;
    const padR = 12 + gaugeW;
    const padT = 20;
    const padB = 22;
    const plotW = Math.max(40, width - padL - padR);
    const plotH = height - padT - padB;
    const muted = dark ? '#94a3b8' : '#475569';

    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.07)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const y = padT + (plotH * i) / 2;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
    }

    // Align values with beat times when available (clean beats share the tail)
    const n = Math.min(d.envelope.length, d.envTimes.length || d.envelope.length);
    const vals = d.envelope.slice(-n).filter(v => Number.isFinite(v) && v > 0);
    const times =
      d.envTimes.length >= vals.length ? d.envTimes.slice(-vals.length) : vals.map((_, i) => i * 1000);

    if (vals.length < 4) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        d.isIntuitive ? 'Listening for your heartbeat signal…' : 'Accumulating R-peak amplitude envelope…',
        padL + plotW / 2,
        height / 2 + 4
      );
      ctx.textAlign = 'left';
      return;
    }

    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const refMv = d.baselineMv;
    let minV = Math.min(...vals, mean * 0.85);
    let maxV = Math.max(...vals, mean * 1.15);
    if (refMv !== null) {
      minV = Math.min(minV, refMv * 0.95);
      maxV = Math.max(maxV, refMv * 1.05);
    }
    minV = Math.max(0, minV * 0.96);
    maxV = maxV * 1.04;
    const span = Math.max(0.1, maxV - minV);
    const t0 = times[0];
    const t1 = times[times.length - 1];
    const tSpan = Math.max(1, t1 - t0);
    const mapX = (t: number) => padL + ((t - t0) / tSpan) * plotW;
    const mapY = (v: number) => padT + plotH - ((v - minV) / span) * plotH;

    if (d.showCorridor) {
      const top = mapY(mean * 1.1);
      const bot = mapY(mean * 0.9);
      ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.07)' : 'rgba(13, 148, 136, 0.07)';
      ctx.fillRect(padL, top, plotW, Math.max(2, bot - top));
    }

    if (refMv !== null) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, mapY(refMv));
      ctx.lineTo(padL + plotW, mapY(refMv));
      ctx.stroke();
      ctx.restore();
    }

    // EDR breath overlay: fitted sinusoid at the demodulated breathing rate
    if (d.showEdr && d.edrBpm > 0 && d.envTimes.length >= vals.length) {
      const f = fitSine(times, vals, d.edrBpm / 60);
      ctx.beginPath();
      const steps = 120;
      for (let k = 0; k <= steps; k++) {
        const tm = t0 + (tSpan * k) / steps;
        const x = mapX(tm);
        const y = mapY(f(tm));
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = dark ? 'rgba(167, 139, 250, 0.55)' : 'rgba(124, 58, 237, 0.5)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Raw beats: faint dots
    ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.4)';
    for (let i = 0; i < vals.length; i++) {
      ctx.beginPath();
      ctx.arc(mapX(times[i]), mapY(vals[i]), 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Smoothed envelope (3-beat centred average)
    ctx.beginPath();
    for (let i = 0; i < vals.length; i++) {
      const a = vals[Math.max(0, i - 1)];
      const b = vals[i];
      const c = vals[Math.min(vals.length - 1, i + 1)];
      const x = mapX(times[i]);
      const y = mapY((a + b + c) / 3);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = d.accent;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(maxV.toFixed(2), padL - 5, padT + 8);
    ctx.fillText(minV.toFixed(2), padL - 5, padT + plotH);
    ctx.textAlign = 'left';
    ctx.fillText(
      d.isIntuitive ? 'Heartbeat strength' : 'R-peak envelope (mV)',
      padL + 4,
      padT - 6
    );
    if (d.showEdr && d.edrBpm > 0) {
      ctx.fillStyle = dark ? '#a78bfa' : '#7c3aed';
      ctx.textAlign = 'right';
      ctx.fillText(
        d.isIntuitive ? `breath wave ${d.edrBpm.toFixed(1)}/min` : `EDR ${d.edrBpm.toFixed(1)} br/min`,
        padL + plotW,
        padT - 6
      );
    }
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(tSpan / 1000)} s`, padL + plotW, height - 6);
    ctx.textAlign = 'left';

    // Modulation-depth gauge + RSA coupling
    if (gaugeW > 0) {
      const gx = width - gaugeW + 8;
      const gw = 18;
      const gTop = padT;
      const gH = plotH;
      ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.06)';
      ctx.fillRect(gx, gTop, gw, gH);
      const mNorm = Math.min(1, d.modIndex / 0.3);
      ctx.fillStyle = dark ? 'rgba(167, 139, 250, 0.7)' : 'rgba(124, 58, 237, 0.6)';
      ctx.fillRect(gx, gTop + gH * (1 - mNorm), gw, gH * mNorm);
      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.fillText(d.isIntuitive ? 'depth' : 'm', gx, height - 6);
      ctx.font = '11px monospace';
      ctx.fillText(d.modIndex.toFixed(2), gx + gw + 4, gTop + gH * (1 - mNorm) + 4);

      const cx = gx + gw + 44;
      const cy = gTop + gH - 22;
      const r = 16;
      ctx.lineWidth = 4;
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.15)' : 'rgba(15, 23, 42, 0.08)';
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI, 2 * Math.PI);
      ctx.stroke();
      ctx.strokeStyle = '#2dd4bf';
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI, Math.PI + Math.PI * Math.min(1, d.coupling));
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(d.isIntuitive ? 'in sync' : 'RSA coh', cx, cy + 12);
      ctx.font = '11px monospace';
      ctx.fillText(`${Math.round(d.coupling * 100)}%`, cx, cy - 4);
      ctx.textAlign = 'left';
    }
  };

  const toggleFreeze = () => {
    setFrozenMetrics(prev =>
      prev
        ? null
        : {
            ...metrics,
            envelopeBuffer: [...(metrics.envelopeBuffer || [])],
            envelopeTimes: [...(metrics.envelopeTimes || [])]
          }
    );
  };

  const deltaMv = baselineMv !== null ? settledAmp - baselineMv : null;
  const stateLabel = buffering
    ? isIntuitive
      ? 'Warming up'
      : 'BUFFERING'
    : isIntuitive
      ? activeMetrics.state === 'LOCKED'
        ? 'Steady'
        : activeMetrics.state === 'JITTER'
          ? 'A little shaky'
          : 'Noisy'
      : activeMetrics.state;

  let coachingCue: string;
  if (buffering) {
    coachingCue = isIntuitive
      ? 'Sit still for about 20 seconds while the carrier settles.'
      : 'Collecting 6+ clean beats for baseline-corrected envelope; 20 beats over 15 s for EDR.';
  } else if (deltaMv !== null && Math.abs(deltaMv) > 0.15) {
    coachingCue = isIntuitive
      ? `Your signal strength moved ${deltaMv > 0 ? 'up' : 'down'} from your saved anchor. Check posture or strap position.`
      : `Settled R amplitude ${deltaMv >= 0 ? '+' : ''}${deltaMv.toFixed(2)} mV vs ${baselineMv!.toFixed(2)} mV anchor: posture change or electrode drift.`;
  } else if (activeMetrics.state === 'LOCKED') {
    coachingCue = isIntuitive
      ? edrBpm > 0
        ? `Clean signal. Your breathing shows up as a gentle swell, about ${edrBpm.toFixed(0)} breaths a minute.`
        : 'Clean, steady signal. Breathe slowly and the breath wave will appear.'
      : isFrontier
        ? `Carrier locked; respiratory AM depth m=${modIndex.toFixed(2)}, EDR–RSA coherence ${(coupling * 100).toFixed(0)}%.`
        : `Residual jitter ${jitter.toFixed(1)}%, EDR ${edrBpm > 0 ? edrBpm.toFixed(1) + ' br/min' : 'unresolved'}, m=${modIndex.toFixed(2)}.`;
  } else {
    coachingCue = isIntuitive
      ? 'The signal is a bit noisy. Moisten the strap contacts and keep your upper body still.'
      : `Residual jitter ${jitter.toFixed(1)}% exceeds 6%: moisten electrodes, reduce torso motion.${ectopics > 0 ? ` ${ectopics} ectopic beats excluded.` : ''}`;
  }

  const redrawKey = `${envTimes[envTimes.length - 1] ?? envelope.length}-${envelope[envelope.length - 1] ?? 0}-${showCorridor}-${showEdr}-${baselineMv ?? 'none'}-${isDarkMode}-${lens}-${edrBpm.toFixed(1)}`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Heartbeat Strength & Breath', empirical: 'ECG Envelope Carrier Wave' }}
      subtitle={`${isIntuitive ? 'How your breathing shows up in each heartbeat' : 'R-Peak AM Envelope · EDR'} · ${stateLabel}${frozenMetrics ? (isIntuitive ? ' · Paused' : ' · Frozen') : ''}`}
      icon={<Waves className="w-4 h-4 text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'SIGNAL' : 'CARRIER'}
          value={buffering ? '--' : integrity.toFixed(0)}
          unit="%"
          accentColor={accent}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={isIntuitive ? 'Signal' : 'Carrier'}
      coachingAccentColor={accent}
      haloAccentHex={accent}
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
            <>
              <ActionToggleButton
                active={showCorridor}
                onClick={() => setPrefs(p => ({ ...p, showCorridor: !p.showCorridor }))}
                icon={<Layers className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Show normal range' : '±10% Band'}
                accent="emerald"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={showEdr}
                onClick={() => setPrefs(p => ({ ...p, showEdr: !p.showEdr }))}
                icon={<Wind className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Breath Wave' : 'EDR Overlay'}
                accent="violet"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={baselineMv !== null}
                onClick={() =>
                  setPrefs(p => ({ ...p, baselineMv: p.baselineMv !== null ? null : settledAmp }))
                }
                icon={baselineMv !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={
                  baselineMv !== null
                    ? isIntuitive ? 'Forget my normal' : `Ref ${baselineMv.toFixed(2)}mV`
                    : isIntuitive ? 'Mark as my normal' : 'Anchor mV'
                }
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={baselineMv === null && settledAmp <= 0}
              />
              <ActionToggleButton
                active={!!frozenMetrics}
                onClick={toggleFreeze}
                icon={frozenMetrics ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenMetrics ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={redrawKey}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Heartbeat strength over time with your breathing wave' : 'R-wave amplitude envelope with ECG-derived respiration overlay'}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Signal Quality' : 'Carrier Integrity'}
            value={buffering ? '--' : integrity.toFixed(0)}
            unit="%"
            sublabel={stateLabel}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Beat Strength (60 s)' : 'R Amplitude (60 s)'}
            value={buffering ? '--' : settledAmp.toFixed(2)}
            unit={isIntuitive ? undefined : 'mV'}
            sublabel={
              deltaMv !== null
                ? isIntuitive
                  ? `${deltaMv >= 0 ? 'up' : 'down'} ${Math.abs(deltaMv).toFixed(2)} from your normal`
                  : `Δ ${deltaMv >= 0 ? '+' : ''}${deltaMv.toFixed(2)} mV vs ref`
                : isIntuitive
                  ? `from ${settledBeats} beats`
                  : `${settledBeats} beats · baseline-corrected`
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Shakiness' : 'Residual Jitter'}
            value={buffering ? '--' : jitter.toFixed(1)}
            unit="%"
            sublabel={ectopics > 0 ? (isIntuitive ? `${ectopics} odd beats skipped` : `${ectopics} ectopic excluded`) : isIntuitive ? 'lower is better' : 'after EDR removal'}
            accentColor={jitter > 15 ? '#f43f5e' : jitter > 6 ? '#fbbf24' : '#2dd4bf'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Breathing (from ECG)' : 'EDR Rate'}
            value={edrBpm > 0 ? edrBpm.toFixed(1) : '--'}
            unit={isIntuitive ? 'per min' : 'br/min'}
            sublabel={edrBpm > 0 ? (isIntuitive ? 'read from heartbeat swell' : 'AM demodulated') : isIntuitive ? 'needs 15 steady seconds' : 'needs 15 s steady'}
            accentColor="#a78bfa"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Breath Swell' : 'Modulation Index'}
            value={buffering ? '--' : (isIntuitive ? (modIndex * 100).toFixed(0) : modIndex.toFixed(3))}
            unit={isIntuitive ? '%' : 'm'}
            sublabel={isIntuitive ? 'how much breath moves the signal' : '(max−min)/(max+min)'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Breath–Heart Sync' : isFrontier ? 'Carrier–RSA Lock' : 'EDR–RSA Coherence'}
            value={edrBpm > 0 ? (coupling * 100).toFixed(0) : '--'}
            unit="%"
            sublabel={edrBpm > 0 && !isIntuitive ? `phase ${phaseLag.toFixed(0)}°` : isIntuitive ? 'breath and heart moving together' : 'breath vs heart rhythm'}
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          laymanTitle="Your heartbeat carries your breath"
          laymanBody="Each heartbeat shows up as a spike of electrical voltage. When you breathe in and out, your chest and lungs move, and the spikes gently grow and shrink. This module reads that slow swell to estimate your breathing rate from the ECG alone, and checks that the signal is steady enough to trust."
          laymanTakeaway="Steady signal plus a smooth breath wave means good electrode contact and relaxed breathing."
          classicalTitle="ECG-Derived Respiration (AM Demodulation) & Contact Integrity"
          classicalBody="R-peak amplitude is measured against the PR-segment isoelectric line on each clean beat (RR within ±20% of the recent median). Respiration amplitude-modulates this envelope through thoracic impedance and heart-axis rotation. A Lomb-style scan over 0.08–0.5 Hz demodulates the breathing rate (EDR); the residual after a 3-beat moving average is scored as jitter, separating contact noise from healthy breathing modulation. EDR–RSA coherence compares the envelope with the RR tachogram at the breath frequency."
          classicalFormula="m = (A90 − A10)/(A90 + A10)  |  Jitter = mean|A − MA3| / μA  |  Coh = |Sxy|² / (Sxx·Syy)"
          frontierTitle="Bioelectromagnetic Carrier Modulation"
          frontierBody="Read the heartbeat as a carrier wave and the breath as its modulating signal. High coherence between the amplitude envelope (mechanical/axis modulation) and RSA (vagal timing modulation) suggests both channels are being driven by one respiratory rhythm. This is a coupled cardiorespiratory state, which frontier models describe as a single coherent oscillator."
          frontierCitation="Moody et al. (1985) ECG-Derived Respiration; Bartsch et al. (2012) cardiorespiratory phase synchronization"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
