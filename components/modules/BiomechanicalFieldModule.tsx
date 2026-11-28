import React, { useEffect, useRef, useState } from 'react';
import { Move, Compass, Bell, BellOff, RotateCcw } from 'lucide-react';
import { GaitMetrics, SomaticMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl,
  ActionRangeControl
} from '../shared/ModuleTemplatePrimitives';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

interface AccSummary {
  total: number;
  x: number;
  y: number;
  z: number;
  swayFreq: number;
  mechResp: number;
  contractility: number;
}

interface BiomechanicalFieldModuleProps {
  id: string;
  index: number;
  gait: GaitMetrics;
  postureAngle: number;
  microTremor: number;
  somaticMetrics?: SomaticMetrics;
  accData: AccSummary;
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

type FieldView = 'KINEMATICS' | 'THORACIC' | 'SPINAL_TORUS';

const safe = (n: number, fb = 0) => (Number.isFinite(n) && !Number.isNaN(n) ? n : fb);

/**
 * Unified Somatic & Biomechanical Field Workstation.
 * Consolidates Kinematics (posture, tremor, gait symmetry), Thoracic Tide (mechanical chest
 * expansion), Kundalini Spinal Sway (0.10 Hz pendulum), and Somatic Core toroidal stillness
 * into one zero-leak Retina CanvasStage instrument.
 */
export const BiomechanicalFieldModule: React.FC<BiomechanicalFieldModuleProps> = ({
  id,
  index,
  gait,
  postureAngle,
  microTremor,
  somaticMetrics,
  accData,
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
  const [view, setView] = useState<FieldView>('KINEMATICS');
  const [calibratedPitchDeg, setCalibratedPitchDeg] = useState<number | null>(null);
  const [driftChimeEnabled, setDriftChimeEnabled] = useState<boolean>(false);
  const [toleranceDeg, setToleranceDeg] = useState<number>(10);

  const angle = safe(postureAngle);
  const relativeTiltDeg = calibratedPitchDeg !== null ? angle - calibratedPitchDeg : angle;
  const isPostureDrifting = Math.abs(relativeTiltDeg) > toleranceDeg;
  const tremor = safe(microTremor);
  const symmetry = safe(gait.symmetryIndex, 100);
  const respBpm = safe(accData.mechResp * 60);
  const swayHz = safe(accData.swayFreq);
  const somaticScore = Math.max(0, Math.min(100, safe(somaticMetrics?.score, 100)));

  const driftStartRef = useRef<number | null>(null);
  const lastDriftChimeAtRef = useRef<number>(0);

  // Calm debounced posture-drift chime (fires only after >= 2s sustained tilt beyond tolerance, 10s cooldown)
  useEffect(() => {
    if (!isPowered || !driftChimeEnabled) {
      driftStartRef.current = null;
      return;
    }
    const now = Date.now();
    if (isPostureDrifting) {
      if (driftStartRef.current === null) {
        driftStartRef.current = now;
      } else if (now - driftStartRef.current >= 2000 && now - lastDriftChimeAtRef.current >= 10000) {
        lastDriftChimeAtRef.current = now;
        sensoryCueEngine.playChime('release', { freqHz: 396, gainScale: 0.72 });
        sensoryCueEngine.speak('Gently stack your posture back toward neutral.', { interrupt: false });
      }
    } else {
      driftStartRef.current = null;
    }
  }, [isPowered, driftChimeEnabled, isPostureDrifting, angle]);

  const swayTrailRef = useRef<{ x: number; y: number }[]>([]);
  const liveRef = useRef({
    view,
    angle,
    calibratedPitchDeg,
    relativeTiltDeg,
    toleranceDeg,
    tremor,
    symmetry,
    accData,
    somaticScore,
    isDarkMode
  });
  liveRef.current = {
    view,
    angle,
    calibratedPitchDeg,
    relativeTiltDeg,
    toleranceDeg,
    tremor,
    symmetry,
    accData,
    somaticScore,
    isDarkMode
  };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const {
      view: modeView,
      angle: tiltDeg,
      calibratedPitchDeg: calRef,
      relativeTiltDeg: relTilt,
      toleranceDeg: tolDeg,
      tremor: trem,
      symmetry: sym,
      accData: acc,
      somaticScore: score,
      isDarkMode: dark
    } = liveRef.current;

    ctx.clearRect(0, 0, width, height);

    if (modeView === 'KINEMATICS') {
      const splitX = width * 0.44;
      const cx = splitX / 2;
      const cy = height / 2;
      const horizonR = Math.min(splitX, height) * 0.34;

      // Left: Artificial Posture Horizon (Z-axis pitch)
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, horizonR, 0, Math.PI * 2);
      ctx.stroke();

      // Dashed neutral upright reference line when calibrated
      if (calRef !== null) {
        const calRad = (Math.max(-45, Math.min(45, calRef)) * Math.PI) / 180;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(calRad);
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-horizonR * 0.94, 0);
        ctx.lineTo(horizonR * 0.94, 0);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      const pitchRad = (Math.max(-45, Math.min(45, tiltDeg)) * Math.PI) / 180;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(pitchRad);
      ctx.strokeStyle = Math.abs(relTilt) <= tolDeg ? '#2dd4bf' : '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-horizonR * 0.82, 0);
      ctx.lineTo(horizonR * 0.82, 0);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -horizonR * 0.45);
      ctx.lineTo(0, horizonR * 0.45);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        calRef !== null
          ? `ΔPITCH ${relTilt >= 0 ? '+' : ''}${relTilt.toFixed(1)}° (REF ${calRef.toFixed(0)}°)`
          : `PITCH ${tiltDeg.toFixed(1)}°`,
        cx,
        height - 10
      );

      // Divider
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
      ctx.beginPath();
      ctx.moveTo(splitX, 14);
      ctx.lineTo(splitX, height - 14);
      ctx.stroke();

      // Right Top: Deterministic Micro-Tremor Spectral Ripple
      const rx = splitX + 16;
      const rw = width - rx - 14;
      const tremMidY = height * 0.34;
      const amp = Math.min(26, Math.max(2, trem * 1800));

      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const u = i / 60;
        const x = rx + u * rw;
        const wave =
          Math.sin(u * 22 + elapsed * 7.5) * 0.55 +
          Math.sin(u * 47 - elapsed * 11.2) * 0.3 +
          Math.cos(u * 13 + elapsed * 4.1) * 0.15;
        const y = tremMidY + wave * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = trem < 0.006 ? '#22d3ee' : '#fbbf24';
      ctx.lineWidth = 1.75;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.fillText(`MICRO-TREMOR ${(trem * 1000).toFixed(1)} mG`, rx, 16);

      // Right Bottom: Gait L/R Symmetry Balance Bar
      const barY = height * 0.74;
      ctx.fillStyle = dark ? '#1e293b' : '#cbd5e1';
      ctx.fillRect(rx, barY - 3, rw, 6);
      ctx.fillStyle = sym >= 88 ? '#2dd4bf' : '#fbbf24';
      const fillW = (Math.max(0, Math.min(100, sym)) / 100) * rw;
      ctx.fillRect(rx, barY - 3, fillW, 6);

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.fillText(`GAIT SYMMETRY ${sym.toFixed(0)}%`, rx, barY - 10);
      ctx.fillText(`ACC VECTOR ${acc.total.toFixed(3)} g`, rx, barY + 18);
    } else if (modeView === 'THORACIC') {
      // Mechanical Thoracic Ribcage Expansion (driven by Acc X tilt & mechResp)
      const cx = width / 2;
      const cy = height / 2;
      const rateHz = acc.mechResp > 0.03 ? acc.mechResp : 0.1;
      const breathWave = Math.sin(elapsed * Math.PI * 2 * rateHz) + acc.x * 0.25;
      const expansion = Math.max(0.55, Math.min(1.45, 1 + breathWave * 0.22));

      // Central sternum axis
      ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(2, 132, 199, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 58);
      ctx.lineTo(cx, cy + 58);
      ctx.stroke();

      // 7 articulated thoracic rib ellipses
      for (let i = 0; i < 7; i++) {
        const norm = (i - 3) / 3; // -1..+1
        const yOff = norm * 48;
        const ribW = (width * 0.24) * expansion * (1 - Math.abs(norm) * 0.26);
        const ribH = 14 * expansion;
        ctx.beginPath();
        ctx.ellipse(cx, cy + yOff, Math.max(8, ribW), Math.max(4, ribH), 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(34, 211, 238, ${(0.85 - Math.abs(norm) * 0.4).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `THORACIC EXPANSION · ${(rateHz * 60).toFixed(1)} BR/MIN · X-TILT ${acc.x.toFixed(2)}g`,
        cx,
        height - 10
      );
      ctx.textAlign = 'left';
    } else {
      // SPINAL_TORUS: 0.10 Hz Spinal Sway Pendulum + Somatic Stillness Torus
      const cx = width / 2;
      const cy = height / 2;
      const tension = Math.max(0, Math.min(1, 1 - score / 100));
      const majorR = Math.min(width, height) * 0.25;
      const minorR = majorR * 0.44;
      const color = tension > 0.5 ? '#f43f5e' : '#22d3ee';

      // Toroidal stillness rings
      const coils = 36;
      for (let i = 0; i < coils; i++) {
        const theta = (i / coils) * Math.PI * 2 + elapsed * (0.25 + tension * 0.9);
        const sx = cx + Math.cos(theta) * majorR;
        const sy = cy + Math.sin(theta) * majorR;
        const jitter = tension * Math.sin(i * 6 + elapsed * 6) * 7;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(4, minorR + jitter), 0, Math.PI * 2);
        ctx.strokeStyle = tension > 0.5 ? 'rgba(244, 63, 94, 0.16)' : 'rgba(34, 211, 238, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Live Spinal Pendulum Lissajous cursor (subtracting ~1G gravity on Y if upright)
      const centeredY = Math.abs(acc.y) > 0.5 ? acc.y - Math.sign(acc.y) * 0.98 : acc.y;
      const freq = acc.swayFreq > 0.02 ? acc.swayFreq : 0.1;
      const px = cx + Math.max(-width * 0.36, Math.min(width * 0.36, centeredY * 95 + Math.sin(elapsed * Math.PI * 2 * freq) * 28));
      const py = cy + Math.cos(elapsed * Math.PI * 2 * freq * 0.5) * 22;

      const trail = swayTrailRef.current;
      trail.push({ x: px, y: py });
      if (trail.length > 90) trail.shift();

      if (trail.length > 2) {
        ctx.beginPath();
        trail.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.strokeStyle = '#a855f7';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`SPINAL SWAY ${freq.toFixed(2)} Hz · STILLNESS ${Math.round(score)}%`, cx, height - 10);
      ctx.textAlign = 'left';
    }
  };

  const somaticColor = somaticScore >= 70 ? '#2dd4bf' : somaticScore >= 45 ? '#fbbf24' : '#f43f5e';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Somatic & Biomechanical Field"
      subtitle="3-Axis Kinematics · Thoracic Tide · Spinal Resonance"
      icon={<Move className="w-4 h-4 text-cyan-400" />}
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
          label={calibratedPitchDeg !== null ? 'ΔTilt' : 'Tilt'}
          value={`${relativeTiltDeg >= 0 ? '+' : ''}${relativeTiltDeg.toFixed(1)}°`}
          accentColor={!isPostureDrifting ? '#10b981' : '#f59e0b'}
        />
      }
      coachingPrefix="Thoracic Kinematics"
      coachingAccentColor={!isPostureDrifting ? '#10b981' : '#f59e0b'}
      coachingCue={
        calibratedPitchDeg !== null
          ? `Drift from calibrated upright neutral is ${relativeTiltDeg >= 0 ? '+' : ''}${relativeTiltDeg.toFixed(1)}° (gate ±${toleranceDeg}°); ${driftChimeEnabled ? 'gentle eyes-closed posture chime armed.' : 'enable Drift Chime for hands-free posture reminders.'}`
          : `Thoracic tilt is ${angle.toFixed(1)}° with somatic steadiness at ${Math.round(somaticScore)}%; calibrate your neutral upright sternum to track eyes-closed posture drift.`
      }
    >
      <div className="flex flex-col gap-4">
        {/* Layer 2 Tactile Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl
                value={view}
                onChange={setView}
                options={[
                  { value: 'KINEMATICS' as const, label: 'Kinematics' },
                  { value: 'THORACIC' as const, label: 'Thoracic Tide' },
                  { value: 'SPINAL_TORUS' as const, label: 'Spinal & Torus' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel="Biomechanical view"
              />
              <ActionToggleButton
                active={calibratedPitchDeg !== null}
                accent="amber"
                isDarkMode={isDarkMode}
                onClick={() => {
                  setCalibratedPitchDeg(angle);
                  sensoryCueEngine.playChime('lock', { freqHz: 432, gainScale: 0.5 });
                }}
                icon={<Compass size={12} />}
                label={calibratedPitchDeg !== null ? `Ref ${calibratedPitchDeg.toFixed(0)}°` : 'Calibrate Upright'}
                title="Capture current upright pitch as neutral posture zero-reference"
              />
              {calibratedPitchDeg !== null && (
                <ActionToggleButton
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={() => setCalibratedPitchDeg(null)}
                  icon={<RotateCcw size={11} />}
                  label="Clear Ref"
                />
              )}
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={driftChimeEnabled}
                accent="emerald"
                isDarkMode={isDarkMode}
                onClick={() => setDriftChimeEnabled(v => !v)}
                icon={driftChimeEnabled ? <Bell size={12} /> : <BellOff size={12} />}
                label={driftChimeEnabled ? 'Drift Chime On' : 'Drift Chime'}
                title="Play a calm chime if posture drifts beyond tolerance for 2+ seconds"
              />
              {(driftChimeEnabled || calibratedPitchDeg !== null) && (
                <ActionRangeControl
                  label="Gate"
                  value={toleranceDeg}
                  min={5}
                  max={20}
                  step={1}
                  valueLabel={`±${toleranceDeg}°`}
                  onChange={setToleranceDeg}
                  accent="amber"
                  isDarkMode={isDarkMode}
                />
              )}
            </>
          }
        />

        {/* Unified Retina Canvas Stage */}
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
            ariaLabel="Somatic and 3-axis biomechanical kinematics visualizer"
          />
        </div>

        {/* 4 Unified Telemetry Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Somatic Stillness"
            value={Math.round(somaticScore)}
            unit="%"
            sublabel={somaticMetrics?.state || 'TUNED'}
            accentColor={somaticColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={calibratedPitchDeg !== null ? 'Relative Pitch' : 'Posture Pitch'}
            value={`${relativeTiltDeg >= 0 ? '+' : ''}${relativeTiltDeg.toFixed(1)}`}
            unit="°"
            sublabel={!isPostureDrifting ? 'Within upright gate' : `Beyond ±${toleranceDeg}° gate`}
            accentColor={!isPostureDrifting ? '#2dd4bf' : '#fbbf24'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Mech Breath"
            value={respBpm > 0.5 ? respBpm.toFixed(1) : '--'}
            unit="br/m"
            sublabel="Thoracic tilt rate"
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Spinal Sway"
            value={swayHz.toFixed(2)}
            unit="Hz"
            sublabel={Math.abs(swayHz - 0.1) < 0.025 ? '0.10 Hz Entrained' : `Sym ${Math.round(symmetry)}%`}
            accentColor="#a855f7"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="3-Axis Thoracic Accelerometry & Posture Mechanics"
          classicalBody="Decodes the Polar H10 200 Hz 3-axis accelerometer into postural pitch (Z-tilt), muscular micro-tremor floor, bilateral gait symmetry, mechanical chest-wall breathing rate (X-axis), and slow postural sway (Y-axis)."
          classicalFormula="Pitch = atan2(a_x, √(a_y² + a_z²))   |   |a| = √(a_x² + a_y² + a_z²)"
          frontierTitle="Somatic Tensegrity & Piezoelectric Stillness"
          frontierBody="Quiet structural alignment reduces extraneous myofascial noise and synchronizes rhythmic diaphragmatic and spinal oscillation (~0.10 Hz) with the cardiovascular Mayer wave."
          frontierCitation="Oschman (2015) — Connective Tissue Tensegrity & Mechanotransduction"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
