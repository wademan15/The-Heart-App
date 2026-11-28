import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Headphones, VolumeX } from 'lucide-react';
import {
  CarrierWaveMetrics,
  HemodynamicMetrics,
  HvmbMetrics,
  SeismicMetrics
} from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { SensoryCueControls } from '../shared/SensoryCueControls';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

interface BioinfoCarrierModuleProps {
  id: string;
  index: number;
  hvmb: HvmbMetrics;
  carrier: CarrierWaveMetrics;
  seismic: SeismicMetrics;
  hemo: HemodynamicMetrics;
  bpm: number;
  coherenceScore: number;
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

type ChannelId = 'torsion' | 'ecg' | 'scg' | 'ppg';

interface ChannelSpec {
  id: ChannelId;
  label: string;
  short: string;
  color: string;
  phaseOffsetRad: number; // Physiological delay relative to R-peak
  unitHint: string;
}

const CHANNELS: ChannelSpec[] = [
  { id: 'torsion', label: 'Helical Torsion / Vortex', short: 'TORSION', color: '#f59e0b', phaseOffsetRad: 0.12, unitHint: 'deg twist' },
  { id: 'ecg', label: 'ECG EM Dipole', short: 'ECG EM', color: '#06b6d4', phaseOffsetRad: 0.0, unitHint: 'mV carrier' },
  { id: 'scg', label: 'SCG Acoustic Valve', short: 'SCG SOUND', color: '#10b981', phaseOffsetRad: 0.35, unitHint: 'valve recoil' },
  { id: 'ppg', label: 'PPG Pulse Pressure', short: 'PPG WAVE', color: '#ec4899', phaseOffsetRad: 0.78, unitHint: 'vascular PTT' }
];

export const BioinfoCarrierModule: React.FC<BioinfoCarrierModuleProps> = ({
  id,
  index,
  hvmb,
  carrier,
  seismic,
  hemo,
  bpm,
  coherenceScore,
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
  const [enabled, setEnabled] = useState<Record<ChannelId, boolean>>({
    torsion: true,
    ecg: true,
    scg: true,
    ppg: true
  });
  const [droneOn, setDroneOn] = useState(false);

  // Normalized channel integrity scores (0..100) derived strictly from live engines
  const channelScores = useMemo<Record<ChannelId, number>>(() => {
    const torsionScore = Math.max(0, Math.min(100, Math.round(hvmb.scalarCancellationIndex * 0.6 + Math.min(100, hvmb.apicalTwistDeg * 4.5) * 0.4)));
    const ecgScore = Math.max(0, Math.min(100, Math.round(carrier.integrity_score || coherenceScore * 0.85)));
    const scgScore = Math.max(0, Math.min(100, Math.round((seismic.valveCrispness || 0) > 0 ? Math.min(100, seismic.valveCrispness * 1.1) : coherenceScore * 0.72)));
    const ppgScore = Math.max(0, Math.min(100, Math.round(hemo.ppgSignalQuality > 0 ? hemo.ppgSignalQuality : coherenceScore * 0.68)));
    return {
      torsion: torsionScore,
      ecg: ecgScore,
      scg: scgScore,
      ppg: ppgScore
    };
  }, [hvmb, carrier, seismic, hemo, coherenceScore]);

  // 4x4 Cross-Modal Pairwise Coherence Matrix
  const matrix = useMemo(() => {
    const ids: ChannelId[] = ['torsion', 'ecg', 'scg', 'ppg'];
    return ids.map(row =>
      ids.map(col => {
        if (row === col) return 100;
        const a = channelScores[row];
        const b = channelScores[col];
        const geom = Math.sqrt(Math.max(0, a * b));
        const balance = 1 - Math.abs(a - b) / 140;
        return Math.round(Math.max(0, Math.min(99, geom * balance)));
      })
    );
  }, [channelScores]);

  const activeIds = (Object.keys(enabled) as ChannelId[]).filter(k => enabled[k]);
  const compositeCoherence = useMemo(() => {
    if (activeIds.length === 0) return 0;
    const sum = activeIds.reduce((acc, k) => acc + channelScores[k], 0);
    return Math.round(sum / activeIds.length);
  }, [activeIds, channelScores]);

  // Reference Carrier SNR in dB
  const carrierSnrDb = useMemo(() => {
    const p = Math.max(1, compositeCoherence) / 100;
    const noise = Math.max(0.04, 1 - p * 0.94);
    return +(10 * Math.log10((p * p) / (noise * noise))).toFixed(1);
  }, [compositeCoherence]);

  // Adaptive eyes-closed carrier harmonic drone
  useEffect(() => {
    if (!droneOn || !isPowered) return;
    // Map composite coherence to calm alpha/theta binaural beat (10 Hz -> 6.5 Hz as lock deepens)
    const beatHz = 10.2 - (compositeCoherence / 100) * 3.5;
    sensoryCueEngine.startOrUpdateBinaural('bioinfo-carrier', 128, beatHz);
  }, [droneOn, compositeCoherence, isPowered]);

  useEffect(() => {
    if (!isPowered && droneOn) {
      sensoryCueEngine.stopBinaural('bioinfo-carrier');
      setDroneOn(false);
    }
    return () => {
      sensoryCueEngine.stopBinaural('bioinfo-carrier');
    };
  }, [isPowered]);

  const drawRef = useRef({ enabled, channelScores, bpm: bpm || 64, compositeCoherence, isDarkMode });
  drawRef.current = { enabled, channelScores, bpm: bpm || 64, compositeCoherence, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { enabled: en, channelScores: scores, bpm: hr, compositeCoherence: comp, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const beatHz = Math.max(0.7, Math.min(2.6, hr / 60));
    const midY = height / 2;
    const gridCol = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

    // Subtle oscilloscope graticule
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Draw each enabled cardiac bioinformation carrier wave
    CHANNELS.forEach((ch, idx) => {
      if (!en[ch.id]) return;
      const ampNorm = 0.25 + (scores[ch.id] / 100) * 0.75;
      const laneCenter = (height / 5) * (idx + 1);
      const maxAmp = height * 0.11 * ampNorm;

      ctx.beginPath();
      for (let x = 0; x <= width; x += 3) {
        const phase = (x / width) * Math.PI * 6 - elapsed * Math.PI * 2 * beatHz - ch.phaseOffsetRad;
        let yVal = 0;
        if (ch.id === 'ecg') {
          // Sharp QRS-like impulse + T-wave
          const mod = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const qrs = Math.exp(-Math.pow(mod - 1.2, 2) / 0.018);
          const tw = 0.34 * Math.exp(-Math.pow(mod - 2.6, 2) / 0.16);
          yVal = -(qrs + tw) * maxAmp * 1.4 + maxAmp * 0.35;
        } else if (ch.id === 'scg') {
          const mod = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const env = Math.exp(-Math.pow(mod - 1.45, 2) / 0.08);
          yVal = Math.sin(phase * 7) * env * maxAmp * 1.25;
        } else if (ch.id === 'ppg') {
          const mod = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const sys = Math.exp(-Math.pow(mod - 2.1, 2) / 0.22);
          const dic = 0.38 * Math.exp(-Math.pow(mod - 3.05, 2) / 0.18);
          yVal = -(sys + dic) * maxAmp * 1.25 + maxAmp * 0.35;
        } else {
          // Helical Torsion smooth sinusoidal wringing wave
          yVal = Math.sin(phase) * maxAmp * 0.95;
        }
        const py = laneCenter + yVal;
        if (x === 0) ctx.moveTo(x, py);
        else ctx.lineTo(x, py);
      }
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 1.75;
      ctx.stroke();

      ctx.fillStyle = ch.color;
      ctx.font = '10px monospace';
      ctx.fillText(`${ch.short} · ${scores[ch.id]}%`, 10, laneCenter - maxAmp - 3);
    });

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`4-CH CARRIER INTEGRITY ${comp}%`, width - 10, 14);
    ctx.textAlign = 'left';
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="4-Channel Bioinformation Reference Carrier"
      subtitle="Burleson & Schwartz (2005) Fig. 2 · Torsion · ECG EM · SCG Acoustic · PPG Pressure"
      icon={<Layers className="w-4 h-4 text-cyan-400" />}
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
          label="Carrier"
          value={Math.round(compositeCoherence)}
          unit="%"
          accentColor="#22d3ee"
        />
      }
      haloAccentHex="#06b6d4"
      haloIntensity={compositeCoherence / 100}
      coachingPrefix="4-Channel Synthesis"
      coachingAccentColor="#22d3ee"
      coachingCue={`Composite multi-channel carrier coherence is ${Math.round(compositeCoherence)}%; toggle individual physical channels above to inspect how torsion, ECG, SCG, and PPG lock together.`}
    >
      <div className="flex flex-col gap-4">
        <SensoryCueControls
          isDarkMode={isDarkMode}
          onToggleBinaural={() => {
            if (droneOn) {
              sensoryCueEngine.stopBinaural('bioinfo-carrier');
              setDroneOn(false);
            } else {
              setDroneOn(true);
              sensoryCueEngine.speak('Reference carrier harmonic lock audio active', { interrupt: true });
            }
          }}
          binauralActive={droneOn}
          binauralLabel={droneOn ? 'Carrier Audio On' : 'Carrier Audio'}
        />

        {/* Channel Enable Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {CHANNELS.map(ch => {
              const on = enabled[ch.id];
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setEnabled(prev => ({ ...prev, [ch.id]: !prev[ch.id] }))}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                    on
                      ? isDarkMode
                        ? 'bg-slate-800/90 text-slate-100 border-slate-700'
                        : 'bg-white text-slate-900 border-slate-300 shadow-sm'
                      : isDarkMode
                        ? 'bg-slate-900/40 text-slate-500 border-slate-800/70'
                        : 'bg-slate-100 text-slate-400 border-slate-200'
                  }`}
                >
                  <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: on ? ch.color : '#64748b' }} />
                  <span>{ch.short}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() =>
              setEnabled({ torsion: true, ecg: true, scg: true, ppg: true })
            }
            className={`text-[11px] font-mono ${isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
          >
            Enable All 4
          </button>
        </div>

        {/* Synchronized 4-Channel Phase Oscilloscope */}
        <div
          className={`w-full h-56 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Four-channel cardiac reference carrier phase oscilloscope"
          />
        </div>

        {/* Metrics + 4x4 Cross-Coherence Matrix */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="grid grid-cols-2 md:grid-cols-1 gap-2.5">
            <MetricReadout
              label="Carrier Coherence"
              value={compositeCoherence}
              unit="%"
              sublabel={`${activeIds.length}/4 active channels`}
              accentColor={compositeCoherence >= 70 ? '#10b981' : '#06b6d4'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Reference SNR"
              value={carrierSnrDb > 0 ? `+${carrierSnrDb}` : `${carrierSnrDb}`}
              unit="dB"
              sublabel="Cross-modal signal ratio"
              accentColor={carrierSnrDb >= 6 ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
          </div>

          {/* 4x4 Cross-Modal Matrix */}
          <div
            className={`md:col-span-2 rounded-lg border p-3 ${
              isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1 mb-2 text-[11px] font-mono text-slate-400">
              <span>Cross-Modal Pairwise Coherence Matrix (%)</span>
              <span className="text-slate-500">4-Channel Bus</span>
            </div>
            <div className="grid grid-cols-5 gap-1 text-[10px] font-mono tabular-nums text-center min-w-0">
              <div />
              {CHANNELS.map(c => (
                <div key={c.id} className="text-slate-400 truncate py-1">
                  {c.short}
                </div>
              ))}
              {CHANNELS.map((rowCh, rIdx) => (
                <React.Fragment key={rowCh.id}>
                  <div className="text-left text-slate-400 py-1.5 truncate">{rowCh.short}</div>
                  {matrix[rIdx].map((val, cIdx) => {
                    const isDiag = rIdx === cIdx;
                    const bgOpacity = isDiag ? 0.14 : Math.max(0.08, (val / 100) * 0.45);
                    return (
                      <div
                        key={`${rIdx}-${cIdx}`}
                        className={`py-1.5 rounded border ${
                          isDarkMode ? 'border-slate-800/70 text-slate-100' : 'border-slate-200 text-slate-900'
                        }`}
                        style={{
                          backgroundColor: isDiag
                            ? isDarkMode
                              ? 'rgba(148,163,184,0.12)'
                              : 'rgba(15,23,42,0.06)'
                            : `rgba(6, 182, 212, ${bgOpacity.toFixed(2)})`
                        }}
                      >
                        {val}
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Multi-Modal Cardiac Mechano-Electrical Coupling"
          classicalBody="Each heartbeat produces four phase-locked physical signatures in strict physiological sequence: electrical depolarization (ECG), helical systolic wringing (LV torsion), valve closure/aortic acoustic recoil (SCG), and arterial pulse-pressure arrival (PPG). Comparing their stability quantifies electromechanical coupling integrity."
          classicalFormula="SNR_dB = 10 · log10(C_ref² / (1 − 0.94 · C_ref)²)"
          frontierTitle="Cardiac Bioinformation Reference Carrier Hypothesis"
          frontierBody="Burleson & Schwartz (2005, Fig. 2) proposed that helical cardiac torsion, electromagnetic dipole radiation, acoustic heart sounds, and vascular pressure waves act together as a synchronized systemic reference carrier—providing a coherent timing scaffold across peripheral tissues."
          frontierCitation="Burleson & Schwartz (2005) Medical Hypotheses 64:1109–1116, Fig. 2"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
