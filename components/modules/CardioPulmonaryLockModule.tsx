import React, { useRef, useState } from 'react';
import { Infinity as InfinityIcon, Radar, Activity, Pause, Play } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ActionToggleButton,
  ActionRangeControl
} from '../shared/ModuleTemplatePrimitives';

interface CardioPulmonaryLockModuleProps {
  id: string;
  index: number;
  accBuffer: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
  rr: number;
  cpcCoherence: number;
  cpcSpectrum: number[];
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

type LockView = 'LISSAJOUS' | 'CPC_SPECTRUM' | 'SONAR';

const safe = (n: number, fb = 0) => (Number.isFinite(n) && !Number.isNaN(n) ? n : fb);

/**
 * Unified Cardio-Pulmonary Phase Lock Workstation.
 * Consolidates the Lissajous Breath(X) × Heart(Y) phase orbit and the Thomas CPC
 * cross-spectral coupling & sonar biofeedback engine into one ref-stabilized Retina stage.
 */
export const CardioPulmonaryLockModule: React.FC<CardioPulmonaryLockModuleProps> = ({
  id,
  index,
  accBuffer,
  rr,
  cpcCoherence,
  cpcSpectrum,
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
  const [view, setView] = useState<LockView>('LISSAJOUS');
  const [lissajousLock, setLissajousLock] = useState(0);
  const [lockThreshold, setLockThreshold] = useState(60);
  const [isFrozen, setIsFrozen] = useState(false);

  const coh = Math.max(0, Math.min(100, safe(cpcCoherence)));

  // Ref-stabilized physics so heartbeat prop updates NEVER tear down or restart rAF!
  const liveRef = useRef({ rr, coh, cpcSpectrum, view, lockThreshold, isFrozen, isDarkMode });
  liveRef.current = { rr, coh, cpcSpectrum, view, lockThreshold, isFrozen, isDarkMode };

  const physRef = useRef({
    smoothBreath: 0,
    smoothRr: 850,
    breathHist: [] as number[],
    rrHist: [] as number[],
    trail: [] as { x: number; y: number }[],
    lockScore: 0,
    lastUiSync: 0,
    radarBlips: Array.from({ length: 32 }, (_, i) => ({
      angle: ((i * 137.508) % 360) * (Math.PI / 180),
      r: 0.22 + ((i * 29) % 72) / 100
    }))
  });

  const handleDraw = ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const { rr: liveRr, coh: liveCoh, cpcSpectrum: spec, view: curView, lockThreshold: thresh, isFrozen: frozen, isDarkMode: dark } = liveRef.current;
    const phys = physRef.current;

    if (!frozen) {
      // Continuously integrate breath × RR phase orbit in background even when viewing Spectrum/Sonar
      const buf = accBuffer.current;
      const rawBreath = buf && buf.length > 0 ? buf[buf.length - 1].x : Math.sin(elapsed * 0.628) * 0.08;
      const targetRr = liveRr > 300 && liveRr < 1900 ? liveRr : 850;

      const alphaB = Math.min(1, dt * 4.5);
      const alphaR = Math.min(1, dt * 3.0);
      phys.smoothBreath += (rawBreath - phys.smoothBreath) * alphaB;
      phys.smoothRr += (targetRr - phys.smoothRr) * alphaR;

      phys.breathHist.push(phys.smoothBreath);
      phys.rrHist.push(phys.smoothRr);
      if (phys.breathHist.length > 260) phys.breathHist.shift();
      if (phys.rrHist.length > 260) phys.rrHist.shift();

      let minB = Infinity;
      let maxB = -Infinity;
      for (let i = 0; i < phys.breathHist.length; i++) {
        const v = phys.breathHist[i];
        if (v < minB) minB = v;
        if (v > maxB) maxB = v;
      }
      let minR = Infinity;
      let maxR = -Infinity;
      for (let i = 0; i < phys.rrHist.length; i++) {
        const v = phys.rrHist[i];
        if (v < minR) minR = v;
        if (v > maxR) maxR = v;
      }

      if (maxB - minB < 0.02) {
        maxB += 0.05;
        minB -= 0.05;
      }
      if (maxR - minR < 40) {
        maxR += 40;
        minR -= 40;
      }

      const normX = (phys.smoothBreath - minB) / (maxB - minB);
      const normY = (phys.smoothRr - minR) / (maxR - minR);
      phys.trail.push({ x: normX, y: normY });
      if (phys.trail.length > 130) phys.trail.shift();

      const dist = Math.hypot(normX - 0.5, normY - 0.5);
      const dev = Math.abs(dist - 0.36);
      phys.lockScore = Math.max(0, Math.min(100, phys.lockScore + (dev < 0.14 ? 0.65 : -0.45)));

      const now = performance.now();
      if (now - phys.lastUiSync > 250) {
        phys.lastUiSync = now;
        setLissajousLock(Math.round(phys.lockScore));
      }
    }

    ctx.clearRect(0, 0, width, height);

    if (curView === 'LISSAJOUS') {
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) * 0.36;
      const isLocked = phys.lockScore >= thresh;

      // Ideal circular 90° phase-lock target ring
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Axis crosshairs
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
      ctx.beginPath();
      ctx.moveTo(cx - radius * 1.15, cy);
      ctx.lineTo(cx + radius * 1.15, cy);
      ctx.moveTo(cx, cy - radius * 1.15);
      ctx.lineTo(cx, cy + radius * 1.15);
      ctx.stroke();

      // Recency-faded Lissajous orbit
      const tr = phys.trail;
      for (let i = 1; i < tr.length; i++) {
        const p1 = tr[i - 1];
        const p2 = tr[i];
        const x1 = cx + (p1.x - 0.5) * 2.1 * radius;
        const y1 = cy - (p1.y - 0.5) * 2.1 * radius;
        const x2 = cx + (p2.x - 0.5) * 2.1 * radius;
        const y2 = cy - (p2.y - 0.5) * 2.1 * radius;
        const prog = i / tr.length;
        ctx.strokeStyle = isLocked
          ? `rgba(251, 191, 36, ${(0.12 + prog * 0.85).toFixed(2)})`
          : `rgba(34, 211, 238, ${(0.12 + prog * 0.85).toFixed(2)})`;
        ctx.lineWidth = 1.4 + prog * 2.2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      if (tr.length > 0) {
        const last = tr[tr.length - 1];
        const hx = cx + (last.x - 0.5) * 2.1 * radius;
        const hy = cy - (last.y - 0.5) * 2.1 * radius;
        ctx.beginPath();
        ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = isLocked ? '#fbbf24' : '#22d3ee';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Thoracic Breath (X) ↔ RR Period (Y)', cx, height - 8);
      ctx.textAlign = 'left';
    } else if (curView === 'CPC_SPECTRUM') {
      const padL = 32;
      const padR = 14;
      const padT = 18;
      const padB = 24;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;

      // Band shading: LFC (0.01–0.10 Hz amber) vs HFC (0.10–0.40 Hz teal)
      const splitX = padL + plotW * 0.25;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.08)';
      ctx.fillRect(padL, padT, splitX - padL, plotH);
      ctx.fillStyle = 'rgba(45, 212, 191, 0.08)';
      ctx.fillRect(splitX, padT, padL + plotW - splitX, plotH);

      const bins = spec && spec.length > 2 ? spec : [];
      if (bins.length > 2) {
        const maxVal = Math.max(0.1, ...bins);
        const barW = Math.max(2, plotW / bins.length - 1.5);
        bins.forEach((v, i) => {
          const x = padL + (i / bins.length) * plotW;
          const bh = (Math.max(0, v) / maxVal) * plotH * 0.92;
          const isHfc = x >= splitX;
          ctx.fillStyle = isHfc ? '#2dd4bf' : '#fbbf24';
          ctx.fillRect(x, padT + plotH - bh, barW, bh);
        });
      } else {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.font = '11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Accumulating cross-spectral RR × EDR coupling bins...', width / 2, height / 2);
      }

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('LFC (0.01–0.1 Hz)', padL + 4, padT + 12);
      ctx.fillStyle = '#2dd4bf';
      ctx.fillText('HFC (0.1–0.4 Hz Restorative)', splitX + 6, padT + 12);
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.fillText('0.01 Hz', padL, height - 6);
      ctx.textAlign = 'right';
      ctx.fillText('0.40 Hz', width - padR, height - 6);
      ctx.textAlign = 'left';
    } else {
      // SONAR biofeedback lock radar
      const cx = width / 2;
      const cy = height / 2;
      const maxR = Math.min(width, height) * 0.4;
      const isStrong = liveCoh >= thresh;

      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.14)';
      [0.33, 0.66, 1.0].forEach(s => {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * s, 0, Math.PI * 2);
        ctx.stroke();
      });

      const sweep = elapsed * 1.6;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR);
      grad.addColorStop(0, 'rgba(45, 212, 191, 0)');
      grad.addColorStop(1, isStrong ? 'rgba(45, 212, 191, 0.25)' : 'rgba(251, 191, 36, 0.2)');
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR, sweep - 0.55, sweep);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Clutter shrinks as coherence rises
      const clutterCount = Math.round(((100 - liveCoh) / 100) * phys.radarBlips.length);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.7)';
      for (let i = 0; i < clutterCount; i++) {
        const b = phys.radarBlips[i];
        const bx = cx + Math.cos(b.angle) * b.r * maxR;
        const by = cy + Math.sin(b.angle) * b.r * maxR;
        ctx.beginPath();
        ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Central lock reticle
      const lockR = 10 + (1 - liveCoh / 100) * 18;
      ctx.strokeStyle = isStrong ? '#2dd4bf' : '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, lockR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(isStrong ? 'CARDIO-PULMONARY LOCK ACQUIRED' : 'SMOOTH BREATH TO CLEAR CLUTTER', cx, height - 8);
      ctx.textAlign = 'left';
    }
  };

  const locked = coh >= lockThreshold || lissajousLock >= lockThreshold;
  const accent = locked ? '#fbbf24' : '#22d3ee';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Cardio-Pulmonary Phase Lock"
      subtitle={`Lissajous Orbit & Thomas CPC · ${locked ? 'Phase Locked' : 'Aligning'}`}
      icon={<InfinityIcon className="w-4 h-4 text-cyan-400" />}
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
          label="CPC"
          value={Math.round(coh)}
          unit="%"
          accentColor={accent}
        />
      }
      coachingPrefix={locked ? '90° Quadrature Lock' : 'Seeking Quadrature'}
      coachingAccentColor={accent}
      coachingCue={
        locked
          ? `Breath and RR period are phase-locked above your ${lockThreshold}% target; an open circular orbit marks maximal gas-exchange efficiency.`
          : `Aim for an open circular Lissajous loop (target ≥ ${lockThreshold}%); collapsed diagonal lines mean breath and heart-rate acceleration are still drifting out of quadrature.`
      }
    >
      <div className="flex flex-col gap-4">
        {/* View Switcher + Lock Threshold & Freeze */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={`inline-flex items-center p-0.5 rounded-lg border ${
              isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            {(
              [
                { key: 'LISSAJOUS', label: 'Lissajous Orbit', icon: InfinityIcon },
                { key: 'CPC_SPECTRUM', label: 'CPC Spectrum', icon: Activity },
                { key: 'SONAR', label: 'Lock Sonar', icon: Radar }
              ] as const
            ).map(tab => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setView(tab.key)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    view === tab.key
                      ? isDarkMode
                        ? 'bg-slate-800 text-amber-300'
                        : 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon size={11} />
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <ActionRangeControl
              label="Lock"
              value={lockThreshold}
              min={45}
              max={85}
              step={5}
              valueLabel={`${lockThreshold}%`}
              onChange={setLockThreshold}
              accent="amber"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={isFrozen}
              onClick={() => setIsFrozen(v => !v)}
              icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
              label={isFrozen ? 'Resume' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </div>
        </div>

        {/* Retina Canvas Stage */}
        <div
          className={`w-full h-56 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={35}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Cardio-pulmonary Lissajous phase orbit and CPC coherence spectrum"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="CPC Coherence"
            value={Math.round(coh)}
            unit="%"
            sublabel="Cross-spectral coupling"
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Orbit Circularity"
            value={lissajousLock}
            unit="%"
            sublabel="90° Breath-HR quadrature"
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Coupling State"
            value={locked ? 'LOCKED' : 'ALIGNING'}
            sublabel={`RR ${Math.round(rr)} ms`}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Thomas Cardiopulmonary Coupling (CPC) & Lissajous Phase"
          classicalBody="Plots chest-wall respiration (X) directly against beat-to-beat RR period (Y) alongside their cross-spectral coherence (CPC). At physiological resonance (~6 breaths/min), breath and heart rate oscillate in smooth 90° phase quadrature, tracing a clean open circle and lifting High-Frequency Coupling (HFC)."
          classicalFormula="CPC(f) = | S_RR,EDR(f) |² / ( S_RR(f) · S_EDR(f) )"
          frontierTitle="Cardiorespiratory Phase Entrainment"
          frontierBody="Circular phase locking minimizes metabolic phase friction between pulmonary gas exchange and cardiac stroke timing, maximizing baroreflex harmonic gain."
          frontierCitation="Thomas et al. (2005) Sleep — Cardiopulmonary Coupling Spectrogram"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
