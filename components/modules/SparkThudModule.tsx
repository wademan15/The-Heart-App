import React, { useRef, useState } from 'react';
import { Zap, Pause, Play, Volume2 } from 'lucide-react';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

interface SparkThudModuleProps {
  id: string;
  index: number;
  pepLatency: number; // ms
  ecgBuffer: React.MutableRefObject<{ i: number; v: number }[]>;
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

type SweepWindowMs = 1600 | 2400 | 4000;

const safe = (n: number, fb = 0) => (Number.isFinite(n) && !Number.isNaN(n) ? n : fb);

export const SparkThudModule: React.FC<SparkThudModuleProps> = ({
  id,
  index,
  pepLatency,
  ecgBuffer,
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
  const [windowMs, setWindowMs] = useState<SweepWindowMs>(2400);
  const [frozen, setFrozen] = useState<{
    pep: number;
    now: number;
    ecg: { i: number; v: number }[];
    acc: { t: number; x: number; y: number; z: number }[];
  } | null>(null);

  const pep = safe(frozen ? frozen.pep : pepLatency);
  const isCalibrating = pep <= 0;
  const drive =
    isCalibrating
      ? { label: 'Calibrating', color: '#94a3b8' }
      : pep < 75
        ? { label: 'High Sympathetic Drive', color: '#fbbf24' }
        : pep < 115
          ? { label: 'Balanced Contractility', color: '#2dd4bf' }
          : { label: 'Relaxed Pre-Ejection', color: '#38bdf8' };

  const liveRef = useRef({ pep, windowMs, frozen, isDarkMode });
  liveRef.current = { pep, windowMs, frozen, isDarkMode };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { pep: curPep, windowMs: sweepMs, frozen: snap, isDarkMode: dark } = liveRef.current;
    ctx.clearRect(0, 0, width, height);

    const midY = height / 2;
    const ecgMid = height * 0.27;
    const scgMid = height * 0.74;
    const now = snap ? snap.now : Date.now();
    const startTime = now - sweepMs;

    // Channel divider & faint grid
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Channel 1: ECG Spark (Amber)
    const ecgRaw = snap ? snap.ecg : ecgBuffer.current || [];
    const ecgSlice = ecgRaw.filter(p => p.i >= startTime && p.i <= now);
    if (ecgSlice.length >= 2) {
      let maxV = 0.8;
      for (let i = 0; i < ecgSlice.length; i++) {
        const a = Math.abs(ecgSlice[i].v);
        if (a > maxV) maxV = a;
      }
      const scaleY = (height * 0.2) / maxV;

      ctx.beginPath();
      for (let i = 0; i < ecgSlice.length; i++) {
        const p = ecgSlice[i];
        const x = ((p.i - startTime) / sweepMs) * width;
        const y = ecgMid - p.v * scaleY;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    } else {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Awaiting ECG Electrical Spark...', width / 2, ecgMid + 4);
      ctx.textAlign = 'left';
    }

    // Channel 2: SCG Z-Axis Mechanical Recoil (Sky Blue)
    const accRaw = snap ? snap.acc : accBuffer.current || [];
    const accSlice = accRaw.filter(p => p.t >= startTime && p.t <= now);
    if (accSlice.length >= 2) {
      let sumZ = 0;
      let maxAbsZ = 0;
      for (let i = 0; i < accSlice.length; i++) {
        sumZ += accSlice[i].z;
        const az = Math.abs(accSlice[i].z);
        if (az > maxAbsZ) maxAbsZ = az;
      }
      const meanZ = sumZ / accSlice.length;
      const unitScale = maxAbsZ > 20 ? 1 / 1000 : 1; // Auto-detect Polar mG vs SI G

      let maxAc = 0.05;
      for (let i = 0; i < accSlice.length; i++) {
        const ac = Math.abs((accSlice[i].z - meanZ) * unitScale);
        if (ac > maxAc) maxAc = ac;
      }
      const scaleY = (height * 0.19) / maxAc;

      ctx.beginPath();
      for (let i = 0; i < accSlice.length; i++) {
        const p = accSlice[i];
        const x = ((p.t - startTime) / sweepMs) * width;
        const zAc = (p.z - meanZ) * unitScale;
        const y = scgMid - zAc * scaleY;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    } else {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Awaiting 3-Axis Seismocardiogram Recoil...', width / 2, scgMid + 4);
      ctx.textAlign = 'left';
    }

    // Visual PEP interval bracket marker when active
    if (curPep > 0) {
      const x1 = width * 0.78;
      const dx = Math.max(6, (curPep / sweepMs) * width);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.beginPath();
      ctx.moveTo(x1, ecgMid - 18);
      ctx.lineTo(x1, scgMid + 18);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.beginPath();
      ctx.moveTo(x1 + dx, ecgMid - 18);
      ctx.lineTo(x1 + dx, scgMid + 18);
      ctx.stroke();
      ctx.restore();
    }

    // Channel badges (plain text, zero pills)
    ctx.font = '10px monospace';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`CH1 · ECG SPARK (mV) · ${(sweepMs / 1000).toFixed(1)}s`, 10, 14);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`CH2 · SCG Z-RECOIL (g)${snap ? ' · FROZEN' : ''}`, 10, midY + 14);
  };

  const handleHearSparkThud = () => {
    const delayMs = pep > 0 ? Math.max(40, Math.min(200, Math.round(pep))) : 95;
    // Exact Web Audio hardware-scheduled Q-spark click followed by aortic-opening thud after `delayMs`
    sensoryCueEngine.playScheduledTone(0, 1180, 28, -0.25);
    sensoryCueEngine.playScheduledTone(delayMs, 118, 90, 0.25);
  };

  const toggleFreeze = () => {
    setFrozen(prev =>
      prev
        ? null
        : {
            pep: safe(pepLatency),
            now: Date.now(),
            ecg: (ecgBuffer.current || []).slice(-600),
            acc: (accBuffer.current || []).slice(-900)
          }
    );
  };

  const coachingCue = isCalibrating
    ? 'Aligning 130 Hz ECG QRS onset with 200 Hz Z-axis aortic recoil to measure Pre-Ejection Period.'
    : pep < 75
      ? `Short ${Math.round(pep)} ms electromechanical delay reflects strong β-adrenergic ventricular contractility — tap Hear Spark→Thud to feel this interval.`
      : pep < 115
        ? `Balanced ${Math.round(pep)} ms Spark→Thud coupling — electrical excitation converts smoothly into aortic valve opening.`
        : `Relaxed ${Math.round(pep)} ms pre-ejection delay confirms low sympathetic cardiac contractility load.`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Electromechanical Coupling (PEP)"
      subtitle={`ECG Spark → SCG Valve Thud · ${drive.label}${frozen ? ' · Frozen' : ''}`}
      icon={<Zap className="w-4 h-4 text-amber-400" />}
      headerContent={
        <HeaderStatusReadout
          label="PEP"
          value={isCalibrating ? '--' : Math.round(pep)}
          unit="ms"
          accentColor={drive.color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix="Coupling"
      coachingAccentColor={drive.color}
      haloAccentHex={drive.color}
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
            <ActionSegmentedControl<SweepWindowMs>
              ariaLabel="Electromechanical sweep window"
              options={[
                { value: 1600, label: '1.6s' },
                { value: 2400, label: '2.4s' },
                { value: 4000, label: '4.0s' }
              ]}
              value={windowMs}
              onChange={setWindowMs}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionToggleButton
                onClick={handleHearSparkThud}
                icon={<Volume2 className="w-3.5 h-3.5" />}
                label={isCalibrating ? 'Hear 95ms Demo' : `Hear ${Math.round(pep)}ms Delay`}
                accent="amber"
                isDarkMode={isDarkMode}
                title="Audition your exact Q-spark to aortic-opening delay via Web Audio scheduling"
              />
              <ActionToggleButton
                active={!!frozen}
                onClick={toggleFreeze}
                icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozen ? 'Resume' : 'Freeze'}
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
            mode={frozen ? 'ondemand' : 'continuous'}
            maxFps={40}
            redrawKey={`${windowMs}-${!!frozen}-${Math.round(pep)}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Dual-channel synchronized ECG and seismocardiogram Z-axis trace"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <MetricReadout
            label="Pre-Ejection Period (PEP)"
            value={isCalibrating ? '--' : Math.round(pep)}
            unit="ms"
            sublabel="Q-onset to aortic opening"
            accentColor={drive.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="β-Adrenergic State"
            value={drive.label}
            sublabel="Shorter PEP = stronger inotropy"
            accentColor={drive.color}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Pre-Ejection Period (Sympathetic Inotropy)"
          classicalBody="Measures the electromechanical delay between electrical ventricular depolarization (ECG Q/R spark) and physical aortic valve opening recoil on the chest accelerometer (SCG Z-axis thud). Because PEP is governed primarily by β-adrenergic sympathetic contractility rather than vagal tone, it cleanly complements HRV."
          classicalFormula="PEP = t(SCG_AO_peak) − t(ECG_QRS_onset)  [Typical rest: 80–120 ms]"
          frontierTitle="Electromechanical Transduction Bridge"
          frontierBody="Visualizes the precise millisecond handshake where bioelectric excitation converts into helical myocardial torsion and acoustic pressure propagation."
          frontierCitation="Cacioppo et al. (1994) Psychophysiology — PEP as Sympathetic Index"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};

