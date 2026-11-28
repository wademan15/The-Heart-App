import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Radio, Sliders, Square, Play, RotateCcw, CheckCircle2 } from 'lucide-react';
import { useResonanceScan, RESONANCE_STEPS } from '../../hooks/useResonanceScan';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { audioArbiter } from '../../services/audioArbiter';
import { BellType, NoiseColor } from '../../types';

interface Props {
  bpm: number;
  rrIntervals: number[];
  onLockFrequency: (freq: number) => void;
  audioConfig: {
    waveVolume: number;
    toneVolume?: number;
    chimeVolume: number;
    inhalePitch: number;
    exhalePitch: number;
    noiseType: NoiseColor;
    bellType: BellType;
  };
  setAudioConfig: React.Dispatch<React.SetStateAction<any>>;
  audioEnabled: boolean;
  toggleAudio: () => void;
  playChime: (pitch: number) => void;
  playOceanWave: (direction: 'In' | 'Out', duration: number) => void;
  mode: any;
  theme: any;
  isDarkMode: boolean;
  id: string;
  index: number;
  isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

export const ResonanceTunerModule: React.FC<Props> = ({
  bpm,
  rrIntervals,
  onLockFrequency,
  audioConfig,
  setAudioConfig,
  audioEnabled,
  toggleAudio,
  playChime,
  playOceanWave,
  mode,
  isDarkMode,
  id,
  index,
  isMinimized,
  onToggleMinimize,
  onDragStart,
  onDragOver,
  onDrop,
  onOpenInfo,
  onTogglePower,
  isPowered = true
}) => {
  const [stepDurationSec, setStepDurationSec] = useState<15 | 30>(30);
  const [showSettings, setShowSettings] = useState(false);
  const [lockedBanner, setLockedBanner] = useState<number | null>(null);

  const {
    status,
    currentFreq,
    progress,
    timeLeft,
    results,
    bestFreq,
    startScan,
    stopScan,
    currentAmplitude
  } = useResonanceScan(bpm, rrIntervals, stepDurationSec);

  const phaseStartRef = useRef<number>(performance.now());
  const statusRef = useRef(status);
  statusRef.current = status;
  const freqRef = useRef(currentFreq);
  freqRef.current = currentFreq;
  const resultsRef = useRef(results);
  resultsRef.current = results;
  const bestFreqRef = useRef(bestFreq);
  bestFreqRef.current = bestFreq;
  const currentAmpRef = useRef(currentAmplitude);
  currentAmpRef.current = currentAmplitude;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;

  // Register with AudioArbiter so Breath Studio & Resonance Tuner never overlap
  useEffect(() => {
    const unregister = audioArbiter.register('resonance_tuner', 'PACER', () => {
      stopScan();
    });
    return () => {
      unregister();
      audioArbiter.release('resonance_tuner');
    };
  }, [stopScan]);

  const handleStart = () => {
    audioArbiter.claim('resonance_tuner', 'PACER');
    phaseStartRef.current = performance.now();
    setLockedBanner(null);
    startScan();
  };

  const handleStop = () => {
    stopScan();
    audioArbiter.release('resonance_tuner');
  };

  // Reset pacer phase cleanly on each frequency step transition
  useEffect(() => {
    if (status === 'SCANNING') {
      phaseStartRef.current = performance.now();
    }
  }, [status, currentFreq]);

  // Coordinated audio cues during sweep
  useEffect(() => {
    if (status !== 'SCANNING' || !audioEnabled || !isPowered) return;

    const cycleSec = 60 / currentFreq;
    const halfSec = cycleSec / 2;
    let timer: ReturnType<typeof setTimeout>;
    let dir: 'In' | 'Out' = 'In';

    const tick = () => {
      if (dir === 'In') {
        playChime(audioConfig.inhalePitch);
        playOceanWave('In', halfSec);
        dir = 'Out';
      } else {
        playChime(audioConfig.exhalePitch);
        playOceanWave('Out', halfSec);
        dir = 'In';
      }
      timer = setTimeout(tick, halfSec * 1000);
    };

    tick();
    return () => clearTimeout(timer);
  }, [status, currentFreq, audioEnabled, isPowered, audioConfig.inhalePitch, audioConfig.exhalePitch, playChime, playOceanWave]);

  // Left Canvas: Retina Breathing Sweep Pacer
  const drawSweepPacer = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const maxR = Math.min(width, height) * 0.36;
    const minR = maxR * 0.3;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.12)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (statusRef.current === 'SCANNING') {
      const freq = freqRef.current;
      const cycleMs = (60 / freq) * 1000;
      const tInCycle = ((performance.now() - phaseStartRef.current) % cycleMs) / cycleMs;
      const isInhale = tInCycle < 0.5;
      const phaseProgress = isInhale ? tInCycle * 2 : (tInCycle - 0.5) * 2;
      const smooth = 0.5 - 0.5 * Math.cos(phaseProgress * Math.PI);
      const scale = isInhale ? smooth : 1 - smooth;

      const r = minR + scale * (maxR - minR);
      const accent = isInhale ? '#ec4899' : '#10b981';

      const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      grad.addColorStop(0, `${accent}55`);
      grad.addColorStop(1, `${accent}10`);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
      ctx.font = '600 20px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`${freq.toFixed(1)} BPM`, cx, cy - 8);

      ctx.fillStyle = accent;
      ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(isInhale ? 'INHALE' : 'EXHALE', cx, cy + 13);
    } else if (statusRef.current === 'COMPLETE' && bestFreqRef.current) {
      const r = maxR * 0.72 + Math.sin(elapsed * 2) * 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16,185,129,0.14)';
      ctx.fill();
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
      ctx.font = '600 22px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`${bestFreqRef.current.toFixed(1)} BPM`, cx, cy - 8);
      ctx.fillStyle = '#10b981';
      ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`PEAK ${(60 / bestFreqRef.current).toFixed(1)}s CYCLE`, cx, cy + 14);
    } else {
      const r = maxR * 0.52 + Math.sin(elapsed * 1.5) * 4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = dark ? 'rgba(236,72,153,0.45)' : 'rgba(219,39,119,0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
      ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText('6.5 → 4.5 BPM', cx, cy - 6);
      ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('5-Step RSA Sweep', cx, cy + 12);
    }
  }, []);

  // Right Canvas: Empirical RSA Response Bell Curve across all 5 steps
  const drawRsaCurve = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 34;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);

    const recorded = resultsRef.current;
    const activeStep = statusRef.current === 'SCANNING' ? freqRef.current : null;
    const liveAmp = currentAmpRef.current;

    const maxAmp = Math.max(
      15,
      liveAmp * 1.15,
      ...recorded.map((r) => r.rsaAmplitude * 1.2)
    );

    // Horizontal gridlines
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.1)';
    ctx.lineWidth = 1;
    ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = dark ? '#64748b' : '#64748b';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= 3; i++) {
      const val = (maxAmp / 3) * i;
      const y = padT + plotH - (i / 3) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(val.toFixed(0), padL - 6, y);
    }

    // Bars & curve points for all 5 steps
    const stepCount = RESONANCE_STEPS.length;
    const colW = plotW / stepCount;
    const pts: { x: number; y: number; amp: number; freq: number; isBest: boolean; isLive: boolean }[] = [];

    RESONANCE_STEPS.forEach((step, idx) => {
      const xCenter = padL + colW * (idx + 0.5);
      const found = recorded.find((r) => r.frequency === step);
      const isLive = activeStep === step;
      const amp = found ? found.rsaAmplitude : isLive ? liveAmp : 0;
      const isBest = statusRef.current === 'COMPLETE' && bestFreqRef.current === step;

      const barH = Math.max(0, (amp / maxAmp) * plotH);
      const barW = Math.min(28, colW * 0.48);

      if (found || isLive) {
        ctx.fillStyle = isBest
          ? 'rgba(16,185,129,0.35)'
          : isLive
            ? 'rgba(236,72,153,0.32)'
            : 'rgba(6,182,212,0.22)';
        ctx.fillRect(xCenter - barW / 2, padT + plotH - barH, barW, barH);

        ctx.strokeStyle = isBest ? '#10b981' : isLive ? '#ec4899' : '#06b6d4';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(xCenter - barW / 2, padT + plotH - barH, barW, barH);

        pts.push({
          x: xCenter,
          y: padT + plotH - barH,
          amp,
          freq: step,
          isBest,
          isLive
        });
      } else {
        ctx.fillStyle = dark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.06)';
        ctx.fillRect(xCenter - barW / 2, padT + plotH - 4, barW, 4);
      }

      // X-axis label
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = isBest ? '#10b981' : isLive ? '#ec4899' : dark ? '#94a3b8' : '#475569';
      ctx.font = `${isBest || isLive ? '700' : '500'} 10px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.fillText(step.toFixed(1), xCenter, padT + plotH + 7);
    });

    // Smooth response spline connecting measured points
    if (pts.length >= 2) {
      ctx.beginPath();
      ctx.strokeStyle = dark ? '#38bdf8' : '#0284c7';
      ctx.lineWidth = 2;
      pts.forEach((pt, i) => {
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
    }

    // Value markers
    pts.forEach((pt) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.isBest ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = pt.isBest ? '#10b981' : pt.isLive ? '#ec4899' : '#38bdf8';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`${pt.amp.toFixed(1)}`, pt.x, pt.y - 6);
    });
  }, []);

  const bestResult = results.find((r) => r.frequency === bestFreq);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Resonance Frequency Tuner"
      subtitle="Lehrer–Vaschillo Baroreflex Sweep"
      icon={<Radio className="text-pink-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <span className={`text-[11px] font-mono ${status === 'SCANNING' ? 'text-pink-400 font-semibold' : 'text-slate-400'}`}>
          {status === 'SCANNING'
            ? `${currentFreq.toFixed(1)} BPM · ${Math.ceil(timeLeft)}s`
            : status === 'COMPLETE' && bestFreq
              ? `Peak ${bestFreq.toFixed(1)} BPM`
              : 'Idle'}
        </span>
      }
      audioOverride={{
        active: audioEnabled,
        onToggle: toggleAudio,
        reportInRail: audioEnabled && status === 'SCANNING',
        profileLabel: 'Resonance Sweep Chimes & Ocean Wave',
        tuningSummary:
          status === 'SCANNING'
            ? `${currentFreq.toFixed(1)} BPM · ${Math.ceil(timeLeft)}s left`
            : `Armed (${audioConfig.inhalePitch}→${audioConfig.exhalePitch} Hz) · Start Sweep to hear chimes`
      }}
    >
      <div className="space-y-4">
        {/* Top Action & Pace Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={`inline-flex p-0.5 rounded-lg border ${
              isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            {([15, 30] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                disabled={status === 'SCANNING'}
                onClick={() => setStepDurationSec(sec)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  stepDurationSec === sec
                    ? isDarkMode
                      ? 'bg-slate-800 text-pink-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {sec === 15 ? 'Fast Lab (15s/step)' : 'Clinical (30s/step)'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showSettings
                  ? 'border-pink-500/50 bg-pink-500/15 text-pink-300'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
              title="Sweep Audio Settings"
              aria-pressed={showSettings}
            >
              <Sliders size={12} />
              <span>Mixer</span>
            </button>

            {status === 'SCANNING' ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Square size={12} fill="currentColor" /> Stop Sweep
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStart}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {status === 'COMPLETE' ? <RotateCcw size={12} /> : <Play size={12} fill="currentColor" />}
                {status === 'COMPLETE' ? 'Run New Sweep' : 'Start 5-Step Sweep'}
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Audio Config */}
        {showSettings && (
          <div
            className={`rounded-lg border p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 ${
              isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-slate-400">Wave</span>
                <span className="font-mono tabular-nums">{Math.round(audioConfig.waveVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioConfig.waveVolume}
                onChange={(e) => setAudioConfig((p: any) => ({ ...p, waveVolume: parseFloat(e.target.value) }))}
                className="w-full h-1.5 accent-pink-500"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-slate-400">Chime</span>
                <span className="font-mono tabular-nums">{Math.round(audioConfig.chimeVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioConfig.chimeVolume}
                onChange={(e) => setAudioConfig((p: any) => ({ ...p, chimeVolume: parseFloat(e.target.value) }))}
                className="w-full h-1.5 accent-pink-500"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-slate-400">In Pitch</span>
                <span className="font-mono tabular-nums">{audioConfig.inhalePitch} Hz</span>
              </div>
              <input
                type="range"
                min={110}
                max={520}
                step={5}
                value={audioConfig.inhalePitch}
                onChange={(e) => setAudioConfig((p: any) => ({ ...p, inhalePitch: parseFloat(e.target.value) }))}
                className="w-full h-1.5 accent-pink-500"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-slate-400">Out Pitch</span>
                <span className="font-mono tabular-nums">{audioConfig.exhalePitch} Hz</span>
              </div>
              <input
                type="range"
                min={110}
                max={520}
                step={5}
                value={audioConfig.exhalePitch}
                onChange={(e) => setAudioConfig((p: any) => ({ ...p, exhalePitch: parseFloat(e.target.value) }))}
                className="w-full h-1.5 accent-pink-500"
              />
            </div>
          </div>
        )}

        {/* Dual Retina Viewports: Pacer + RSA Frequency Response Curve */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
          <div
            className={`md:col-span-5 rounded-lg border overflow-hidden min-h-[210px] relative ${
              isDarkMode ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <CanvasStage
              onDraw={drawSweepPacer}
              isMinimized={isMinimized}
              isPowered={isPowered}
              maxFps={60}
              ariaLabel="Resonance sweep breathing guide"
            />
            {status === 'SCANNING' && (
              <div className="absolute bottom-2 left-3 right-3 h-1 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-pink-500 transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}
          </div>

          <div
            className={`md:col-span-7 rounded-lg border p-2.5 flex flex-col justify-between min-h-[210px] ${
              isDarkMode ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-1 mb-1">
              <span>RSA Response Curve (Peak–Trough ΔHR)</span>
              <span>BPM Steps</span>
            </div>
            <div className="flex-1 min-h-[160px]">
              <CanvasStage
                onDraw={drawRsaCurve}
                mode="ondemand"
                redrawKey={`${status}_${results.length}_${Math.round(currentAmplitude * 10)}_${isDarkMode}`}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel="RSA amplitude across breathing frequencies"
              />
            </div>
          </div>
        </div>

        {/* Metrics & Lock Action */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <MetricReadout
            label="Active / Peak Rate"
            value={
              status === 'COMPLETE' && bestFreq
                ? bestFreq.toFixed(1)
                : status === 'SCANNING'
                  ? currentFreq.toFixed(1)
                  : '--'
            }
            unit="BPM"
            sublabel={
              bestFreq ? `${(60 / bestFreq).toFixed(1)}s cycle` : `${stepDurationSec * 5}s total sweep`
            }
            accentColor={status === 'COMPLETE' ? '#10b981' : '#ec4899'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="RSA Amplitude"
            value={
              status === 'COMPLETE' && bestResult
                ? bestResult.rsaAmplitude.toFixed(1)
                : currentAmplitude.toFixed(1)
            }
            unit="BPM"
            sublabel="5th–95th percentile ΔHR"
            accentColor="#06b6d4"
            isDarkMode={isDarkMode}
          />
          <div
            className={`col-span-2 sm:col-span-1 rounded-lg border p-3 flex flex-col justify-between ${
              isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="text-[11px] font-medium text-slate-400">System Calibration</div>
            {bestFreq ? (
              <button
                type="button"
                onClick={() => {
                  onLockFrequency(bestFreq);
                  setLockedBanner(bestFreq);
                }}
                className="mt-2 w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
              >
                <CheckCircle2 size={13} />
                {lockedBanner === bestFreq ? `Locked ${bestFreq.toFixed(1)} BPM` : `Apply ${bestFreq.toFixed(1)} BPM`}
              </button>
            ) : (
              <div className="mt-2 text-[11px] font-mono text-slate-500">
                Complete sweep to lock personal frequency into Breath Studio.
              </div>
            )}
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Lehrer–Vaschillo Resonance Protocol"
          classicalBody="Sweeps 6.5 to 4.5 breaths/min while measuring 5th–95th percentile heart rate swing (RSA amplitude) and RMSSD. The individual peak occurs where respiratory sinus arrhythmia locks in phase with the 0.10 Hz arterial baroreflex delay."
          classicalFormula="RSA_Δ = P95(HR) − P05(HR) · Resonance = argmax_f RSA_Δ(f)"
          frontierTitle="0.10 Hz Cardiorespiratory Standing Wave"
          frontierBody="At personal resonance frequency, cardiac acceleration and arterial baroreceptor feedback form a high-Q standing wave across vascular and thoracic cavities, minimizing metabolic phase drag."
          frontierCitation="Vaschillo et al. (2006) · Lehrer & Gevirtz (2014) · Biofeedback Resonance"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
