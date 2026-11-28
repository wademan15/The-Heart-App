import React, { useRef } from 'react';
import { Zap } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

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
  const pep = safe(pepLatency);
  const isCalibrating = pep <= 0;
  const drive =
    isCalibrating
      ? { label: 'Calibrating', color: '#94a3b8' }
      : pep < 75
        ? { label: 'High Sympathetic Drive', color: '#fbbf24' }
        : pep < 115
          ? { label: 'Balanced Contractility', color: '#2dd4bf' }
          : { label: 'Relaxed Pre-Ejection', color: '#38bdf8' };

  const liveRef = useRef({ pep, isDarkMode });
  liveRef.current = { pep, isDarkMode };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { pep: curPep, isDarkMode: dark } = liveRef.current;
    ctx.clearRect(0, 0, width, height);

    const midY = height / 2;
    const ecgMid = height * 0.27;
    const scgMid = height * 0.74;
    const windowMs = 2400;
    const now = Date.now();
    const startTime = now - windowMs;

    // Channel divider & faint grid
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Channel 1: ECG Spark (Amber)
    const ecgRaw = ecgBuffer.current || [];
    const ecgSlice = ecgRaw.filter(p => p.i >= startTime);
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
        const x = ((p.i - startTime) / windowMs) * width;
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
    const accRaw = accBuffer.current || [];
    const accSlice = accRaw.filter(p => p.t >= startTime);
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
        const x = ((p.t - startTime) / windowMs) * width;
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
      const dx = Math.max(6, (curPep / windowMs) * width);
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
    ctx.fillText('CH1 · ECG SPARK (mV)', 10, 14);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('CH2 · SCG Z-RECOIL (g)', 10, midY + 14);
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Electromechanical Coupling (PEP)"
      subtitle={`ECG Spark → SCG Valve Thud · ${drive.label}`}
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
    >
      <div className="flex flex-col gap-4">
        <div
          className={`w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={40}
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
