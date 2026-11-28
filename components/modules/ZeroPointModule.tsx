import React, { useEffect, useRef, useState } from 'react';
import { Zap, RotateCcw, Bell, BellOff } from 'lucide-react';
import { ZeroPointMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { analyzeBentovStandingWave, AccSamplePoint } from '../../services/bentovDsp';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { useVisibilityPause } from '../../hooks/useVisibilityPause';

interface ZeroPointModuleProps {
  id: string;
  index: number;
  metrics: ZeroPointMetrics;
  accBuffer?: React.MutableRefObject<AccSamplePoint[]>;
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

export const ZeroPointModule: React.FC<ZeroPointModuleProps> = ({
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
  const [manualRefraction, setManualRefraction] = useState<number | null>(null);
  const [chimeOnLock, setChimeOnLock] = useState(false);
  const [mechStats, setMechStats] = useState({ restPointsPerSec: 0, peakFreqHz: 7.0, purity: 0, hasAcc: false });
  const lastChimeRef = useRef(0);

  const refraction = safe(manualRefraction !== null ? manualRefraction : metrics.refraction_index);
  const vacuumScore = Math.max(0, Math.min(100, safe(manualRefraction !== null ? 100 - manualRefraction : metrics.zero_score)));
  const noiseUv = safe(metrics.noise_level_mv * 1000);
  const isHighBpm = (metrics.bpm || 0) > 95 && manualRefraction === null;

  const containerRef = useRef<HTMLDivElement>(null);
  const isVisible = useVisibilityPause(containerRef, isMinimized, isPowered, '160px 0px');
  const shouldPollAcc = isPowered && !isMinimized && (isVisible || chimeOnLock);

  // Poll Bentov mechanical zero-velocity turning points (~14/sec at 7 Hz) from thoracic ACC stream
  useEffect(() => {
    if (!shouldPollAcc) return;
    const timer = window.setInterval(() => {
      const samples = accBuffer?.current || [];
      if (samples.length < 40) {
        setMechStats(prev => (prev.hasAcc ? { restPointsPerSec: 0, peakFreqHz: 7.0, purity: 0, hasAcc: false } : prev));
        return;
      }
      const res = analyzeBentovStandingWave(samples, 3.0);
      setMechStats({
        restPointsPerSec: res.restPointsPerSec,
        peakFreqHz: res.peakFreqHz,
        purity: res.spectralPurity,
        hasAcc: res.hasData
      });
    }, 550);
    return () => window.clearInterval(timer);
  }, [accBuffer, shouldPollAcc]);

  // Optional eyes-closed lock shimmer when both electrical stillness & mechanical rest-point cadence align
  useEffect(() => {
    if (!chimeOnLock || !isPowered || isHighBpm) return;
    const now = Date.now();
    if (vacuumScore >= 82 && now - lastChimeRef.current > 6500) {
      lastChimeRef.current = now;
      sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.7 });
    }
  }, [chimeOnLock, isPowered, isHighBpm, vacuumScore]);

  const stateLabel = isHighBpm
    ? 'HIGH BPM GATE'
    : manualRefraction !== null
      ? refraction <= 15
        ? 'ZERO POINT'
        : refraction <= 45
          ? 'SIGNAL DRIFT'
          : 'TURBULENCE'
      : metrics.state.replace(/_/g, ' ');

  const accent = isHighBpm
    ? '#f97316'
    : vacuumScore >= 85
      ? '#fbbf24'
      : vacuumScore >= 55
        ? '#2dd4bf'
        : '#f43f5e';

  const drawRef = useRef({
    refraction,
    vacuumScore,
    accent,
    phase: metrics.phase,
    isDarkMode,
    restPoints: mechStats.restPointsPerSec,
    mechPurity: mechStats.purity
  });
  drawRef.current = {
    refraction,
    vacuumScore,
    accent,
    phase: metrics.phase,
    isDarkMode,
    restPoints: mechStats.restPointsPerSec,
    mechPurity: mechStats.purity
  };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const {
      refraction: refIdx,
      accent: col,
      phase,
      isDarkMode: dark,
      restPoints,
      mechPurity
    } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const maxR = Math.min(width, height) * 0.42;
    const normRef = Math.max(0, Math.min(1, refIdx / 100));

    // Concentric diastolic gravity well contours
    for (let ring = 1; ring <= 5; ring++) {
      const frac = ring / 5;
      const r = maxR * frac;
      ctx.beginPath();
      const wobble = normRef * 6 * frac;
      for (let s = 0; s <= 72; s++) {
        const theta = (s / 72) * Math.PI * 2;
        const dr = Math.sin(theta * 5 + elapsed * (1.2 + normRef * 3.5)) * wobble;
        const x = cx + Math.cos(theta) * (r + dr);
        const y = cy + Math.sin(theta) * (r + dr);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle =
        ring === 1
          ? col
          : dark
            ? `rgba(148, 163, 184, ${(0.28 - frac * 0.16).toFixed(2)})`
            : `rgba(15, 23, 42, ${(0.22 - frac * 0.12).toFixed(2)})`;
      ctx.lineWidth = ring === 1 ? 1.8 : 1;
      ctx.stroke();
    }

    // Bentov mechanical zero-velocity rest-point ticks around outer ring (~14 turning points/sec)
    const tickCount = Math.max(6, Math.min(20, Math.round(restPoints || 14)));
    const tickAlpha = restPoints > 0 ? 0.25 + (mechPurity / 100) * 0.55 : 0.12;
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2 - Math.PI / 2;
      const r0 = maxR * 1.03;
      const r1 = maxR * 1.11;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.strokeStyle =
        restPoints >= 11 && restPoints <= 17
          ? `rgba(251, 191, 36, ${tickAlpha.toFixed(2)})`
          : dark
            ? `rgba(148, 163, 184, ${tickAlpha.toFixed(2)})`
            : `rgba(71, 85, 105, ${tickAlpha.toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Orbiting diastolic phase particle — collapses toward center stillness as refraction -> 0
    const orbitR = maxR * (0.06 + normRef * 0.82);
    const orbitAngle = elapsed * (0.8 + normRef * 2.6);
    const px = cx + Math.cos(orbitAngle) * orbitR;
    const py = cy + Math.sin(orbitAngle) * orbitR;

    ctx.beginPath();
    ctx.arc(cx, cy, orbitR, orbitAngle - 1.1, orbitAngle);
    ctx.strokeStyle = `${col}88`;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Central Zero-Point anchor
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = normRef < 0.15 ? '#fbbf24' : dark ? '#334155' : '#94a3b8';
    ctx.fill();

    // Orbiting particle
    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText(`GATE: ${phase}`, 10, 15);
    ctx.textAlign = 'right';
    ctx.fillText(`ORBIT r = ${Math.round(refIdx)}% · REST ${restPoints.toFixed(1)}/s`, width - 10, 15);
    ctx.textAlign = 'left';
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Diastolic Zero-Point & Mechanical Rest Stability"
      subtitle={`Isoelectric TP Baseline · Bentov Mechanical Turning Points · ${stateLabel}`}
      icon={<Zap className="w-4 h-4 text-amber-400" />}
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
      customControls={
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            const next = !chimeOnLock;
            setChimeOnLock(next);
            if (next) sensoryCueEngine.playChime('crystal', { freqHz: 528, force: true });
          }}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-mono border transition-colors whitespace-nowrap shrink-0 ${
            chimeOnLock
              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
              : isDarkMode
                ? 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                : 'bg-white text-slate-600 border-slate-300 hover:text-slate-900'
          }`}
          title="Play a soft eyes-closed chime whenever Zero-Point stillness exceeds 82%"
        >
          {chimeOnLock ? <Bell size={11} /> : <BellOff size={11} />}
          <span>{chimeOnLock ? 'Chime On' : 'Chime'}</span>
        </button>
      }
    >
      <div ref={containerRef} className="flex flex-col gap-4">
        <div
          className={`w-full h-52 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Diastolic isoelectric gravity well and mechanical rest-point visualizer"
          />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Stillness Index"
            value={Math.round(vacuumScore)}
            unit="%"
            sublabel={stateLabel}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Diastolic Floor"
            value={noiseUv.toFixed(1)}
            unit="µV"
            sublabel="TP-segment RMS"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Mech Rest Points"
            value={mechStats.hasAcc ? mechStats.restPointsPerSec.toFixed(1) : '--'}
            unit="/s"
            sublabel={mechStats.hasAcc ? `Peak ${mechStats.peakFreqHz.toFixed(2)} Hz` : 'Need ACC'}
            accentColor={mechStats.restPointsPerSec >= 11 && mechStats.restPointsPerSec <= 17 ? '#fbbf24' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Refraction Drift"
            value={Math.round(refraction)}
            unit="%"
            sublabel={`Gate ${metrics.phase}`}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Clean Calibration / Refraction Sandbox Slider */}
        <div
          className={`rounded-lg border px-3.5 py-2.5 flex flex-col gap-2 ${
            isDarkMode ? 'bg-slate-900/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>
              Refraction Inspector {manualRefraction !== null ? '(Manual Override)' : '(Live Passthrough)'}
            </span>
            {manualRefraction !== null && (
              <button
                type="button"
                onClick={() => setManualRefraction(null)}
                className="flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
              >
                <RotateCcw size={11} /> Live
              </button>
            )}
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(refraction)}
            onChange={e => setManualRefraction(parseFloat(e.target.value))}
            className="w-full accent-amber-400 cursor-pointer"
          />
        </div>

        <DualLensPanel
          classicalTitle="TP-Segment Electrical Stillness & Thoracic Turning Points"
          classicalBody="Combines ventricular diastolic ECG quietness (TP-segment microvolt RMS between T-wave end and the next P-wave) with real-time 4.5–9.5 Hz thoracic accelerometer zero-velocity turning points (d(a_z)/dt sign reversals). Low microvolt RMS indicates relaxed thoracic musculature; ~14 turning points/sec corresponds to a ~7 Hz sinusoidal chest-wall oscillation."
          classicalFormula="Stillness = 100 − clamp(RMS_TP / V_ref × 100) · f_rest ≈ 2 · f_aortic"
          frontierTitle="Bentov Mechanical Rest-Point & Isoelectric Ground State"
          frontierBody="In Itzhak Bentov's pendulum mechanics (Ch. 3), a pure ~7 Hz aortic standing wave brings the body-brain system to instantaneous zero velocity roughly 14 times per second at each turning point. Pairing diastolic electrical quietness with rhythmic mechanical rest points models the synchronous stillness window explored in contemplative biofeedback."
          frontierCitation="Bentov (1977) Ch. 3 · Oschman & Oschman (2015) Ground-State Stillness"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
