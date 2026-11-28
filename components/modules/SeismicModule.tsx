import React, { useMemo, useRef } from 'react';
import { Activity } from 'lucide-react';
import { SeismicMetrics } from '../../types';
import { fftRadix2 } from '../../services/signalProcessing';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface SeismicModuleProps {
  id: string;
  index: number;
  metrics: SeismicMetrics;
  accBuffer: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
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

const safe = (n: number, fb = 0) => (Number.isFinite(n) && !Number.isNaN(n) ? n : fb);
const FFT_N = 64;
const BINS = FFT_N / 2;
const HISTORY_COLS = 140;

export const SeismicModule: React.FC<SeismicModuleProps> = ({
  id,
  index,
  metrics,
  accBuffer,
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
  const fftHistoryRef = useRef<Float32Array[]>([]);
  const scratchRef = useRef({
    re: new Float64Array(FFT_N),
    im: new Float64Array(FFT_N),
    hann: Float64Array.from({ length: FFT_N }, (_, i) => 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_N - 1))))
  });

  const darkRef = useRef(isDarkMode);
  darkRef.current = isDarkMode;

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const dark = darkRef.current;
    const { re, im, hann } = scratchRef.current;

    const frame = new Float32Array(BINS);
    const buf = accBuffer.current;

    if (buf && buf.length >= FFT_N) {
      const start = buf.length - FFT_N;
      let sumZ = 0;
      let maxAbs = 0;
      for (let i = 0; i < FFT_N; i++) {
        const z = buf[start + i].z;
        sumZ += z;
        const az = Math.abs(z);
        if (az > maxAbs) maxAbs = az;
      }
      const meanZ = sumZ / FFT_N;
      const unitScale = maxAbs > 20 ? 1 / 1000 : 1; // Auto-scale Polar mG vs SI G

      for (let i = 0; i < FFT_N; i++) {
        re[i] = (buf[start + i].z - meanZ) * unitScale * hann[i];
        im[i] = 0;
      }
      fftRadix2(re, im);

      for (let k = 0; k < BINS; k++) {
        const mag = Math.hypot(re[k], im[k]) / FFT_N;
        frame[k] = Math.min(1, mag * 38);
      }
    }

    const hist = fftHistoryRef.current;
    hist.push(frame);
    if (hist.length > HISTORY_COLS) hist.shift();

    ctx.fillStyle = dark ? '#05080f' : '#0f172a';
    ctx.fillRect(0, 0, width, height);

    const padL = 34;
    const padR = 10;
    const padT = 12;
    const padB = 18;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const colW = plotW / HISTORY_COLS;
    const rowH = plotH / BINS;

    // Inferno-inspired high-contrast spectrogram rendering
    for (let c = 0; c < hist.length; c++) {
      const col = hist[c];
      const px = padL + (HISTORY_COLS - hist.length + c) * colW;
      for (let b = 0; b < BINS; b++) {
        const v = col[b];
        if (v < 0.025) continue;
        const r = Math.min(255, Math.round(v * 320));
        const g = Math.min(255, Math.round(v * v * 230));
        const bl = Math.min(255, Math.round(Math.pow(v, 3.2) * 180 + (1 - v) * 45));
        ctx.fillStyle = `rgb(${r},${g},${bl})`;
        ctx.fillRect(px, padT + plotH - (b + 1) * rowH, colW + 0.6, rowH + 0.6);
      }
    }

    // Frequency guide lines (0, 20, 40, 65 Hz)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 1;
    ctx.font = '9px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';

    [0, 20, 40, 65].forEach(hz => {
      const y = padT + plotH - (hz / 65) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillText(`${hz}Hz`, padL - 4, y + 3);
    });

    // S1/S2 primary valve acoustics band label
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(251, 146, 60, 0.85)';
    ctx.fillText('S1 / S2 Valve Band (15–45 Hz)', padL + 6, padT + 11);
  };

  const crispness = safe(metrics.valveCrispness);
  const murmur = safe(metrics.murmurIndex);
  const acoustics = useMemo(() => {
    if (crispness <= 0.01 && murmur <= 0.01) return { label: 'Awaiting Z-Axis SCG', color: '#94a3b8' };
    if (crispness >= murmur * 1.4) return { label: 'Crisp Valve Transients', color: '#fb923c' };
    return { label: 'Broadband Chest Energy', color: '#fbbf24' };
  }, [crispness, murmur]);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Seismocardiogram Spectrogram"
      subtitle={`Z-Axis Radix-2 STFT (0–65 Hz) · ${acoustics.label}`}
      icon={<Activity className="w-4 h-4 text-orange-400" />}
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
        <div className="w-full h-48 rounded-xl border border-slate-800/80 overflow-hidden bg-[#05080f]">
          <CanvasStage
            mode="continuous"
            maxFps={15}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Real-time Z-axis seismocardiogram STFT spectrogram"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Valve Crispness"
            value={crispness.toFixed(2)}
            sublabel="High-band S1/S2 sharpness"
            accentColor="#fb923c"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Inter-Beat Energy"
            value={murmur.toFixed(2)}
            sublabel="Mid-band floor index"
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="STFT Window"
            value={FFT_N}
            unit="pts"
            sublabel="Hann-windowed Radix-2"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Chest-Wall Seismocardiography (SCG)"
          classicalBody="Applies a 64-point Hann-windowed Radix-2 FFT to the dorso-ventral (Z-axis) chest accelerometer. Mechanical mitral/tricuspid closure (S1) and aortic/pulmonic closure (S2) appear as rhythmic vertical broadband bursts between 15 and 45 Hz. Consumer accelerometer SCG is experimental and non-diagnostic."
          classicalFormula="S(t, f) = | FFT( (z[n] − μ_z) · w_Hann[n] ) |²"
          frontierTitle="Acoustic-Mechanical Cardiac Signature"
          frontierBody="Each heartbeat launches an audible and sub-audible mechanical compression wave through the thoracic cavity, coupling acoustic valve vibrations to fluid pressure pulses."
          frontierCitation="Inan et al. (2015) IEEE JBHI — Ballistocardiography & Seismocardiography"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
