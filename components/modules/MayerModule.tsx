import React, { useMemo, useRef, useState } from 'react';
import { Activity, Pause, Play } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceArea,
  ReferenceLine,
} from 'recharts';
import { ModuleWrapper } from '../ModuleWrapper';
import { MayerWaveMetrics } from '../../types';
import { SpectrumPoint } from '../DiagnosticsSpectrogram';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

interface Props {
  metrics: MayerWaveMetrics;
  spectrum: SpectrumPoint[];
  waveform: { i: number; v: number }[];
  id: string;
  index: number;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type MayerBandMode = 'NARROW' | 'WIDE';

export const MayerModule: React.FC<Props> = ({
  metrics,
  spectrum,
  waveform,
  isDarkMode = true,
  ...props
}) => {
  const [bandMode, setBandMode] = useState<MayerBandMode>('NARROW');
  const [isFrozen, setIsFrozen] = useState(false);
  const frozenSpecRef = useRef<SpectrumPoint[]>([]);
  const frozenWaveRef = useRef<{ i: number; v: number }[]>([]);

  const handleToggleFreeze = () => {
    if (!isFrozen) {
      frozenSpecRef.current = spectrum ? [...spectrum] : [];
      frozenWaveRef.current = waveform ? [...waveform] : [];
    }
    setIsFrozen(v => !v);
  };

  const activeSpec = isFrozen && frozenSpecRef.current.length > 0 ? frozenSpecRef.current : spectrum;
  const activeWave = isFrozen && frozenWaveRef.current.length > 0 ? frozenWaveRef.current : waveform;

  const bandBounds: [number, number] = bandMode === 'NARROW' ? [0.08, 0.12] : [0.05, 0.15];

  const psdData = useMemo(() => {
    if (!activeSpec || activeSpec.length === 0) return [];
    return activeSpec
      .filter((p) => p.f >= 0.02 && p.f <= 0.35)
      .map((p) => ({ f: Number(p.f.toFixed(3)), p: Math.max(0, p.p) }));
  }, [activeSpec]);

  const timeData = useMemo(() => {
    if (!activeWave || activeWave.length === 0) return [];
    return activeWave.slice(-60).map((w, idx) => ({
      idx,
      v: Number.isFinite(w.v) ? Number(w.v.toFixed(1)) : 0,
    }));
  }, [activeWave]);

  const mayerPower = Number.isFinite(metrics.power) ? metrics.power : 0;
  const peakFreq = Number.isFinite(metrics.peakFreq) ? metrics.peakFreq : 0;
  const resonance = Number.isFinite(metrics.resonanceScore) ? metrics.resonanceScore : 0;
  const isLocked = resonance >= 55 && peakFreq >= bandBounds[0] && peakFreq <= bandBounds[1];

  const panelClass = isDarkMode
    ? 'border-slate-800 bg-slate-950/60'
    : 'border-slate-200 bg-slate-50';
  const axisTick = isDarkMode ? '#94a3b8' : '#475569';
  const waveStroke = isDarkMode ? '#38bdf8' : '#0284c7';
  const psdStroke = isDarkMode ? '#fbbf24' : '#d97706';

  return (
    <ModuleWrapper
      title="Mayer Wave & 0.10 Hz Baroreflex Loop"
      subtitle="Arterial Pressure Resonance"
      icon={<Activity size={16} />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          value={peakFreq > 0 ? peakFreq.toFixed(3) : '--'}
          unit="Hz"
          accentColor={isLocked ? '#10b981' : '#fbbf24'}
        />
      }
      coachingPrefix={isLocked ? 'Baroreflex Locked' : '0.10 Hz Loop'}
      coachingAccentColor={isLocked ? '#10b981' : '#fbbf24'}
      coachingCue={
        isLocked
          ? `Dominant oscillation sits inside the ${bandBounds[0].toFixed(2)}–${bandBounds[1].toFixed(2)} Hz Mayer corridor (${resonance.toFixed(0)}% lock); arterial pressure waves and vagal outflow are in phase.`
          : `Current peak is ${peakFreq.toFixed(3)} Hz; smooth 10-second breath cycles (~5s inhale / ~5s exhale) pull heart-rate oscillation directly onto the 0.10 Hz arterial baroreflex loop.`
      }
      {...props}
    >
      <div className="flex flex-col gap-3.5">
        {/* Layer 2: Tactile Action Strip */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Mayer target corridor width"
              value={bandMode}
              onChange={setBandMode}
              accent="amber"
              isDarkMode={isDarkMode}
              options={[
                { value: 'NARROW', label: '0.08–0.12 Hz Strict' },
                { value: 'WIDE', label: '0.05–0.15 Hz Wide LF' }
              ]}
            />
          }
          right={
            <ActionToggleButton
              active={isFrozen}
              onClick={handleToggleFreeze}
              icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
              label={isFrozen ? 'Resume' : 'Freeze'}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          }
        />

        {/* Metric Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Mayer Band Power"
            value={mayerPower.toFixed(0)}
            unit="ms²"
            sublabel={`${bandBounds[0].toFixed(2)}–${bandBounds[1].toFixed(2)} Hz`}
            accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Dominant Peak"
            value={peakFreq.toFixed(3)}
            unit="Hz"
            sublabel={peakFreq > 0 ? `${(1 / Math.max(0.01, peakFreq)).toFixed(1)} s period` : 'Target: 10.0 s'}
            accentColor={isDarkMode ? '#22d3ee' : '#0e7490'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Baroreflex Lock"
            value={resonance.toFixed(0)}
            unit="%"
            sublabel={isLocked ? 'Resonance Engaged' : 'Seeking 0.10 Hz'}
            accentColor={isLocked ? '#10b981' : '#94a3b8'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Loop State"
            value={isLocked ? 'LOCKED' : 'OPEN'}
            sublabel="Arterial Pressure Feedback"
            accentColor={isLocked ? '#10b981' : '#fbbf24'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Dual Synchronized Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className={`rounded-xl border p-2.5 flex flex-col gap-1.5 ${panelClass}`}>
            <div className="flex items-center justify-between px-1">
              <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                Detrended RR Oscillation
              </span>
              <span className={`text-[10px] font-mono tabular-nums ${isDarkMode ? 'text-sky-400' : 'text-sky-700'}`}>
                {isFrozen ? 'Frozen Snapshot' : 'Time Series (ms)'}
              </span>
            </div>
            <div className="h-40 w-full">
              {timeData.length > 2 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={timeData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                    <XAxis dataKey="idx" hide />
                    <YAxis
                      domain={['auto', 'auto']}
                      stroke={axisTick}
                      fontSize={10}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
                        borderColor: isDarkMode ? '#334155' : '#cbd5e1',
                        borderRadius: '0.5rem',
                        fontSize: '11px',
                        color: isDarkMode ? '#f8fafc' : '#0f172a',
                      }}
                      formatter={(v: number) => [`${v} ms`, 'RR Δ']}
                      labelFormatter={(i) => `Sample #${i}`}
                    />
                    <Line
                      type="monotone"
                      dataKey="v"
                      stroke={waveStroke}
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className={`w-full h-full flex items-center justify-center text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  Awaiting RR oscillation waveform...
                </div>
              )}
            </div>
          </div>

          <div className={`rounded-xl border p-2.5 flex flex-col gap-1.5 ${panelClass}`}>
            <div className="flex items-center justify-between px-1">
              <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                Mayer Resonance Spectrum
              </span>
              <span className={`text-[10px] font-mono tabular-nums ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                {bandBounds[0].toFixed(2)}–{bandBounds[1].toFixed(2)} Hz Target
              </span>
            </div>
            <div className="h-40 w-full">
              {psdData.length > 2 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={psdData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="mayerPsdGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={psdStroke} stopOpacity={isDarkMode ? 0.45 : 0.35} />
                        <stop offset="95%" stopColor={psdStroke} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="f"
                      type="number"
                      domain={[0.02, 0.35]}
                      tickFormatter={(v) => `${Number(v).toFixed(2)}`}
                      stroke={axisTick}
                      fontSize={10}
                      tickLine={false}
                    />
                    <YAxis stroke={axisTick} fontSize={10} tickLine={false} width={44} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
                        borderColor: isDarkMode ? '#334155' : '#cbd5e1',
                        borderRadius: '0.5rem',
                        fontSize: '11px',
                        color: isDarkMode ? '#f8fafc' : '#0f172a',
                      }}
                      formatter={(v: number) => [`${v.toFixed(1)} ms²/Hz`, 'Power']}
                      labelFormatter={(f) => `${Number(f).toFixed(3)} Hz`}
                    />
                    <ReferenceArea
                      x1={bandBounds[0]}
                      x2={bandBounds[1]}
                      fill={isDarkMode ? 'rgba(251, 191, 36, 0.16)' : 'rgba(217, 119, 6, 0.14)'}
                      strokeOpacity={0}
                    />
                    <ReferenceLine
                      x={0.1}
                      stroke={psdStroke}
                      strokeDasharray="3 3"
                      label={{ value: '0.10 Hz', position: 'insideTopRight', fill: psdStroke, fontSize: 9 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="p"
                      stroke={psdStroke}
                      strokeWidth={2}
                      fill="url(#mayerPsdGrad)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className={`w-full h-full flex items-center justify-center text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  Computing baroreflex PSD...
                </div>
              )}
            </div>
          </div>
        </div>

        <DualLensPanel
          isDarkMode={isDarkMode}
          classicalTitle="0.10 Hz Arterial Baroreflex Resonance"
          classicalBody="Mayer waves are spontaneous ~10-second (0.10 Hz) oscillations in arterial blood pressure driven by the sympathetic vasomotor baroreflex delay (~5 s). Breathing near 6 breaths/min aligns respiratory sinus arrhythmia with the Mayer wave for maximal heart-rate oscillation amplitude."
          classicalFormula="f_Mayer ≈ 1 / (2 · τ_baroreflex) ≈ 0.10 Hz"
          frontierTitle="Macro-Scale Vascular Standing Wave"
          frontierBody="At 0.10 Hz lock, pressure-pulse reflections and vagal outflow enter constructive phase alignment—maximizing whole-body electromechanical coherence and minimizing dissipative autonomic drag."
          frontierCitation="Julien (2006) Cardiovasc. Res. · Vaschillo et al. (2006)"
        />
      </div>
    </ModuleWrapper>
  );
};
