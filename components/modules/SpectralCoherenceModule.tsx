import React, { useMemo, useRef, useState } from 'react';
import { Sparkles, Pause, Play, Eye } from 'lucide-react';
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
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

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

type SpectralBandFocus = 'ALL' | 'VLF' | 'LF' | 'HF';

const BAND_DOMAINS: Record<SpectralBandFocus, [number, number]> = {
  ALL: [0.01, 0.45],
  VLF: [0.005, 0.05],
  LF: [0.04, 0.16],
  HF: [0.15, 0.45]
};

export const SpectralCoherenceModule: React.FC<Props> = ({
  metrics,
  recursion,
  visualizerData,
  phiColors,
  isDarkMode = true,
  ...props
}) => {
  const [bandFocus, setBandFocus] = useState<SpectralBandFocus>('ALL');
  const [isFrozen, setIsFrozen] = useState(false);
  const [showPhiLines, setShowPhiLines] = useState(true);
  const frozenDataRef = useRef<SpectrumPoint[]>([]);

  const sourceData = isFrozen && frozenDataRef.current.length > 0 ? frozenDataRef.current : visualizerData;

  const handleToggleFreeze = () => {
    if (!isFrozen) {
      frozenDataRef.current = visualizerData ? [...visualizerData] : [];
    }
    setIsFrozen(v => !v);
  };

  const [domainMin, domainMax] = BAND_DOMAINS[bandFocus];

  const chartData = useMemo(() => {
    if (!sourceData || sourceData.length === 0) return [];
    return sourceData
      .filter((pt) => pt.f >= domainMin && pt.f <= domainMax)
      .map((pt) => ({
        f: Number(pt.f.toFixed(3)),
        p: Math.max(0, pt.p),
      }));
  }, [sourceData, domainMin, domainMax]);

  const coherenceScore = Number.isFinite(metrics.coherenceScore) ? metrics.coherenceScore : 0;
  const peakFreq = Number.isFinite(metrics.dominantFreq) ? metrics.dominantFreq : 0;
  const lfHfRatio = Number.isFinite(metrics.lfHfRatio) ? metrics.lfHfRatio : 0;
  const phiIndex = Number.isFinite(recursion?.recursionScore) ? recursion.recursionScore * 100 : 0;
  const fundamental = Number.isFinite(recursion?.fundamentalFreq) ? recursion.fundamentalFreq : 0;

  const phiMarkers = useMemo(() => {
    const base = fundamental > 0.03 ? fundamental : 0.1;
    const f1 = base;
    const f2 = base * 1.618;
    const f3 = base * 2.618;
    return [
      { f: f1, label: 'f₀', color: phiColors[0] || '#d946ef' },
      { f: f2, label: 'Φ·f₀', color: phiColors[1] || '#f59e0b' },
      { f: f3, label: 'Φ²·f₀', color: phiColors[2] || '#0ea5e9' },
    ].filter((m) => m.f >= domainMin && m.f <= domainMax);
  }, [fundamental, phiColors, domainMin, domainMax]);

  const strokeMain = isDarkMode ? '#22d3ee' : '#0284c7';
  const axisTick = isDarkMode ? '#94a3b8' : '#475569';
  const gridBorder = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';

  return (
    <ModuleWrapper
      title="Spectral Coherence & Φ Cascade"
      subtitle="Welch PSD & Golden-Ratio Harmonics"
      icon={<Sparkles size={16} />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label="Coh"
          value={coherenceScore.toFixed(0)}
          unit="%"
          accentColor={coherenceScore >= 70 ? '#22d3ee' : '#f59e0b'}
        />
      }
      coachingPrefix={coherenceScore >= 70 ? 'Narrowband Lock' : 'Spectral Balance'}
      coachingAccentColor={coherenceScore >= 70 ? '#22d3ee' : '#f59e0b'}
      coachingCue={
        coherenceScore >= 70
          ? `Dominant HRV energy is concentrated near ${peakFreq.toFixed(3)} Hz (${coherenceScore.toFixed(0)}% coherence), indicating tight baroreflex–respiratory phase coupling.`
          : `Peak spectral energy sits at ${peakFreq.toFixed(3)} Hz; slow rhythmic breathing near 0.10 Hz (~6 breaths/min) consolidates scattered power into a single tall peak.`
      }
      {...props}
    >
      <div className="flex flex-col gap-3.5">
        {/* Layer 2: Tactile Action Strip */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Spectral frequency band focus"
              value={bandFocus}
              onChange={setBandFocus}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                { value: 'ALL', label: 'All Bands' },
                { value: 'VLF', label: 'VLF' },
                { value: 'LF', label: 'LF 0.1Hz' },
                { value: 'HF', label: 'HF RSA' }
              ]}
            />
          }
          right={
            <>
              <ActionToggleButton
                active={showPhiLines}
                onClick={() => setShowPhiLines(v => !v)}
                icon={<Eye size={12} />}
                label="Φ Lines"
                accent="amber"
                isDarkMode={isDarkMode}
                title="Show or hide golden-ratio harmonic markers"
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Freeze PSD snapshot for inspection"
              />
            </>
          }
        />

        {/* Top Scientific Metric Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Coherence Score"
            value={coherenceScore.toFixed(0)}
            unit="%"
            sublabel={metrics.spectralState || 'Narrowband Peak Ratio'}
            accentColor={isDarkMode ? '#22d3ee' : '#0e7490'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Peak Frequency"
            value={peakFreq.toFixed(3)}
            unit="Hz"
            sublabel={peakFreq > 0 ? `${(peakFreq * 60).toFixed(1)} cycles/min` : 'Calibrating'}
            accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="LF / HF Balance"
            value={lfHfRatio.toFixed(2)}
            unit="ratio"
            sublabel={`LF ${Math.round(metrics.lfNu || 0)}% · HF ${Math.round(metrics.hfNu || 0)}%`}
            accentColor={isDarkMode ? '#34d399' : '#047857'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Φ Cascade Lock"
            value={phiIndex.toFixed(0)}
            unit="%"
            sublabel={`f₀ = ${fundamental.toFixed(3)} Hz`}
            accentColor={isDarkMode ? '#e879f9' : '#a21caf'}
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
                  domain={[domainMin, domainMax]}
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
                {domainMin <= 0.04 && domainMax >= 0.04 && (
                  <ReferenceLine
                    x={0.04}
                    stroke={isDarkMode ? '#475569' : '#94a3b8'}
                    strokeDasharray="3 3"
                    label={{ value: 'VLF', position: 'insideTopLeft', fill: axisTick, fontSize: 9 }}
                  />
                )}
                {domainMin <= 0.15 && domainMax >= 0.15 && (
                  <ReferenceLine
                    x={0.15}
                    stroke={isDarkMode ? '#475569' : '#94a3b8'}
                    strokeDasharray="3 3"
                    label={{ value: 'LF|HF', position: 'insideTopRight', fill: axisTick, fontSize: 9 }}
                  />
                )}
                {showPhiLines &&
                  phiMarkers.map((m) => (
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
          classicalBody="Computes the integrated power within a ±0.015 Hz window around the dominant spectral peak divided by total remaining HRV power (0.04–0.40 Hz). High coherence reflects synchronized respiration and arterial baroreflex oscillation near 0.10 Hz."
          classicalFormula="Coherence = P(f_peak ± 0.015 Hz) / P_total(0.04–0.40 Hz)"
          frontierTitle="Golden-Ratio (Φ) Harmonic Phase Conjugation"
          frontierBody="Maps golden-mean frequency multiples (f₀, Φ·f₀, Φ²·f₀) onto the HRV spectrum to explore non-destructive wave compression and fractal phase-conjugate coherence."
          frontierCitation="McCraty & Shaffer (2015) · Spectral Coherence & Harmonic Ratios"
        />
      </div>
    </ModuleWrapper>
  );
};
