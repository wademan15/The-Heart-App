import React, { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { ModuleWrapper } from '../ModuleWrapper';
import { SpectralMetrics, RecursionMetrics } from '../../types';
import { SpectrumPoint } from '../DiagnosticsSpectrogram';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface Props {
  metrics: SpectralMetrics;
  recursion: RecursionMetrics;
  visualizerData: SpectrumPoint[];
  phiColors: string[];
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

export const SpectralCoherenceModule: React.FC<Props> = ({
  metrics,
  recursion,
  visualizerData,
  phiColors,
  isDarkMode = true,
  ...props
}) => {
  const chartData = useMemo(() => {
    if (!visualizerData || visualizerData.length === 0) return [];
    return visualizerData
      .filter((pt) => pt.f >= 0.01 && pt.f <= 0.45)
      .map((pt) => ({
        f: Number(pt.f.toFixed(3)),
        p: Math.max(0, pt.p),
      }));
  }, [visualizerData]);

  const coherenceScore = Number.isFinite(metrics.coherenceScore) ? metrics.coherenceScore : 0;
  const peakFreq = Number.isFinite(metrics.dominantFreq) ? metrics.dominantFreq : 0;
  const lfHfRatio = Number.isFinite(metrics.lfHfRatio) ? metrics.lfHfRatio : 0;
  const phiIndex = Number.isFinite(recursion?.recursionScore) ? recursion.recursionScore * 100 : 0;
  const fundamental = Number.isFinite(recursion?.fundamentalFreq) ? recursion.fundamentalFreq : 0;

  // Golden ratio harmonic anchor lines derived from the fundamental
  const phiMarkers = useMemo(() => {
    const base = fundamental > 0.03 ? fundamental : 0.1;
    const f1 = base;
    const f2 = base * 1.618;
    const f3 = base * 2.618;
    return [
      { f: f1, label: 'f₀', color: phiColors[0] || '#d946ef' },
      { f: f2, label: 'Φ·f₀', color: phiColors[1] || '#f59e0b' },
      { f: f3, label: 'Φ²·f₀', color: phiColors[2] || '#0ea5e9' },
    ].filter((m) => m.f <= 0.44);
  }, [fundamental, phiColors]);

  const strokeMain = isDarkMode ? '#22d3ee' : '#0284c7';
  const axisTick = isDarkMode ? '#94a3b8' : '#475569';
  const gridBorder = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';

  return (
    <ModuleWrapper
      title="Spectral Coherence & Φ Cascade"
      subtitle="Welch PSD & Golden-Ratio Harmonics"
      icon={<Sparkles size={16} />}
      isDarkMode={isDarkMode}
      {...props}
    >
      <div className="flex flex-col gap-3.5">
        {/* Top Scientific Metric Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Coherence Score"
            value={coherenceScore.toFixed(0)}
            unit="%"
            subtext={metrics.spectralState || 'Narrowband Peak Ratio'}
            accentClass={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Peak Frequency"
            value={peakFreq.toFixed(3)}
            unit="Hz"
            subtext={peakFreq > 0 ? `${(peakFreq * 60).toFixed(1)} cycles/min` : 'Calibrating'}
            accentClass={isDarkMode ? 'text-amber-400' : 'text-amber-700'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="LF / HF Balance"
            value={lfHfRatio.toFixed(2)}
            unit="ratio"
            subtext={`LF ${Math.round(metrics.lfNu || 0)}% · HF ${Math.round(metrics.hfNu || 0)}%`}
            accentClass={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Φ Cascade Lock"
            value={phiIndex.toFixed(0)}
            unit="%"
            subtext={`f₀ = ${fundamental.toFixed(3)} Hz`}
            accentClass={isDarkMode ? 'text-fuchsia-400' : 'text-fuchsia-700'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* PSD Chart with Band & Golden-Ratio Harmonic Markers */}
        <div className={`w-full h-52 rounded-xl border p-2.5 ${gridBorder}`}>
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 14, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="spectralCohGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={strokeMain} stopOpacity={isDarkMode ? 0.45 : 0.35} />
                    <stop offset="95%" stopColor={strokeMain} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="f"
                  type="number"
                  domain={[0.01, 0.45]}
                  tickCount={6}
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
                  formatter={(v: number) => [`${v.toFixed(1)} ms²/Hz`, 'PSD']}
                  labelFormatter={(f) => `Frequency: ${Number(f).toFixed(3)} Hz`}
                />
                <ReferenceLine
                  x={0.04}
                  stroke={isDarkMode ? '#475569' : '#94a3b8'}
                  strokeDasharray="3 3"
                  label={{ value: 'VLF', position: 'insideTopLeft', fill: axisTick, fontSize: 9 }}
                />
                <ReferenceLine
                  x={0.15}
                  stroke={isDarkMode ? '#475569' : '#94a3b8'}
                  strokeDasharray="3 3"
                  label={{ value: 'LF|HF', position: 'insideTopRight', fill: axisTick, fontSize: 9 }}
                />
                {phiMarkers.map((m) => (
                  <ReferenceLine
                    key={m.label}
                    x={m.f}
                    stroke={m.color}
                    strokeWidth={1.5}
                    strokeDasharray="2 2"
                    label={{ value: m.label, position: 'top', fill: m.color, fontSize: 9 }}
                  />
                ))}
                <Area
                  type="monotone"
                  dataKey="p"
                  stroke={strokeMain}
                  strokeWidth={2}
                  fill="url(#spectralCohGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className={`w-full h-full flex items-center justify-center text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              Collecting RR series for Welch spectral density...
            </div>
          )}
        </div>

        {/* Band Legend Strip */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] font-mono tabular-nums ${
            isDarkMode ? 'bg-slate-900/40 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <span>VLF: 0.003–0.04 Hz</span>
          <span>LF (Baroreflex): 0.04–0.15 Hz</span>
          <span>HF (Vagal RSA): 0.15–0.40 Hz</span>
          <span className={isDarkMode ? 'text-fuchsia-400' : 'text-fuchsia-700'}>
            Φ Series: f₀ · 1.618f₀ · 2.618f₀
          </span>
        </div>

        <DualLensPanel
          isDarkMode={isDarkMode}
          classicalTitle="Welch Power Spectral Density & Coherence Ratio"
          classicalText="Computes the integrated power within a ±0.015 Hz window around the dominant spectral peak divided by total remaining HRV power (0.04–0.40 Hz). High coherence reflects synchronized respiration and arterial baroreflex oscillation near 0.10 Hz."
          frontierTitle="Golden-Ratio (Φ) Harmonic Phase Conjugation"
          frontierText="Maps golden-mean frequency multiples (f₀, Φ·f₀, Φ²·f₀) onto the HRV spectrum to explore Winter & Oschman's hypothesis of non-destructive wave compression and fractal phase-conjugate coherence."
        />
      </div>
    </ModuleWrapper>
  );
};
