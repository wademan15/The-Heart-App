import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe, RefreshCw, Volume2 } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  ReferenceLine
} from 'recharts';
import { AlphaMetrics, SpectralMetrics } from '../../types';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { ModuleWrapper } from '../ModuleWrapper';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { SensoryCueControls } from '../shared/SensoryCueControls';
import {
  fetchLiveSpaceWeather,
  getSimulatedSpaceWeather,
  SpaceWeatherScenario,
  SpaceWeatherSnapshot
} from '../../services/spaceWeather';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

interface SpaceWeatherModuleProps {
  id: string;
  index: number;
  spectral: SpectralMetrics;
  alpha: AlphaMetrics;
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

const SCENARIO_OPTIONS: { id: SpaceWeatherScenario; label: string }[] = [
  { id: 'LIVE_NOAA', label: 'Live NOAA' },
  { id: 'QUIET_MIN', label: 'Quiet (Kp 1.7)' },
  { id: 'UNSETTLED', label: 'Unsettled (Kp 3.3)' },
  { id: 'G2_STORM', label: 'G2 Storm (Kp 6)' },
  { id: 'G4_SEVERE', label: 'G4 Severe (Kp 8)' }
];

export const SpaceWeatherModule: React.FC<SpaceWeatherModuleProps> = ({
  id,
  index,
  spectral,
  alpha,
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
  const [scenario, setScenario] = useState<SpaceWeatherScenario>('LIVE_NOAA');
  const [snapshot, setSnapshot] = useState<SpaceWeatherSnapshot>(() =>
    getSimulatedSpaceWeather('QUIET_MIN')
  );
  const [loading, setLoading] = useState(false);
  const [schumannBedOn, setSchumannBedOn] = useState(false);

  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadLive = useCallback(async (force = false) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    const data = await fetchLiveSpaceWeather(force);
    if (!mountedRef.current || seq !== fetchSeqRef.current) return;
    setSnapshot(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isPowered) return;
    if (scenario === 'LIVE_NOAA') {
      loadLive(false);
    } else {
      fetchSeqRef.current++; // Invalidate any in-flight NOAA request so it cannot overwrite the selected preset
      setLoading(false);
      setSnapshot(getSimulatedSpaceWeather(scenario));
    }
  }, [scenario, isPowered, loadLive]);

  // Ambient 7.83 Hz geomagnetic sonification (modulated subtly by IMF Bz southward coupling)
  useEffect(() => {
    if (!schumannBedOn || !isPowered) return;
    const bzShift = Math.max(-0.28, Math.min(0.28, snapshot.imfBzNt * 0.015));
    const beatHz = +(7.83 + bzShift).toFixed(2);
    sensoryCueEngine.startOrUpdateBinaural('space-weather', 128, beatHz);
  }, [schumannBedOn, snapshot.imfBzNt, isPowered]);

  useEffect(() => {
    if (!isPowered && schumannBedOn) {
      sensoryCueEngine.stopBinaural('space-weather');
      setSchumannBedOn(false);
    }
    return () => {
      sensoryCueEngine.stopBinaural('space-weather');
    };
  }, [isPowered]);

  // Compute live Geomagnetic-Autonomic Coupling Proxy (VLF/LF resilience vs geomagnetic storm stress)
  const couplingMetrics = useMemo(() => {
    const vlfRatio =
      spectral.totalPower > 0 ? Math.min(1, spectral.vlfPower / spectral.totalPower) : 0.3;
    const stormLoad = Math.min(1, snapshot.kpIndex / 9 + Math.max(0, -snapshot.imfBzNt) / 25);
    const schumannNorm = Math.max(0, Math.min(1, alpha.schumannScore / 100));
    const autonomicResilience = Math.round(
      Math.max(0, Math.min(100, (1 - stormLoad * 0.45) * (spectral.coherenceScore * 0.65 + schumannNorm * 35)))
    );
    return {
      vlfPct: Math.round(vlfRatio * 100),
      autonomicResilience,
      southwardCoupling: snapshot.imfBzNt < -4 ? 'HIGH SOUTHWARD' : snapshot.imfBzNt < 0 ? 'MILD SOUTHWARD' : 'NORTHWARD SHIELDED'
    };
  }, [spectral, alpha.schumannScore, snapshot]);

  const speakBriefing = () => {
    sensoryCueEngine.playChime('crystal', { freqHz: 432 });
    sensoryCueEngine.speak(
      `Geomagnetic state ${snapshot.geomagneticState.toLowerCase()}. Planetary K index ${snapshot.kpIndex.toFixed(1)}, solar wind ${snapshot.solarWindSpeedKmS} kilometers per second, I M F B z ${snapshot.imfBzNt.toFixed(1)} nanotesla.`,
      { interrupt: true }
    );
  };

  const kpColor = (kp: number) =>
    kp >= 5 ? '#f43f5e' : kp >= 4 ? '#f59e0b' : kp >= 3 ? '#eab308' : '#10b981';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Live Space-Weather & Geomagnetic Coupler"
      subtitle={`NOAA SWPC Telemetry · Kp ${snapshot.kpIndex.toFixed(1)} (${snapshot.geomagneticState}) · ${snapshot.source.replace(/_/g, ' ')}`}
      icon={<Globe className="w-4 h-4 text-cyan-400" />}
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
          label="Kp"
          value={snapshot.kpIndex.toFixed(1)}
          accentColor={kpColor(snapshot.kpIndex)}
        />
      }
      coachingPrefix={snapshot.geomagneticState}
      coachingAccentColor={kpColor(snapshot.kpIndex)}
      coachingCue={`IMF Bz is ${snapshot.imfBzNt.toFixed(1)} nT with ${snapshot.solarWindSpeedKmS} km/s solar wind; ${snapshot.kpIndex >= 4 ? 'elevated geomagnetic flux favors slower, vagally stabilizing exhalations.' : 'quiet magnetospheric conditions support stable autonomic VLF/LF baseline coupling.'}`}
    >
      <div className="flex flex-col gap-4">
        <SensoryCueControls
          isDarkMode={isDarkMode}
          onToggleBinaural={() => {
            if (schumannBedOn) {
              sensoryCueEngine.stopBinaural('space-weather');
              setSchumannBedOn(false);
            } else {
              setSchumannBedOn(true);
              speakBriefing();
            }
          }}
          binauralActive={schumannBedOn}
          binauralLabel={schumannBedOn ? '7.83 Hz Bed On' : '7.83 Hz Bed'}
        />

        {/* Scenario Selector & Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {SCENARIO_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScenario(opt.id)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  scenario === opt.id
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : isDarkMode
                      ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={speakBriefing}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-mono ${
                isDarkMode
                  ? 'border-slate-800 text-slate-300 hover:text-white'
                  : 'border-slate-300 text-slate-700 hover:text-slate-900'
              }`}
              title="Spoken eyes-closed space-weather briefing"
            >
              <Volume2 size={12} />
              <span>Briefing</span>
            </button>
            {scenario === 'LIVE_NOAA' && (
              <button
                type="button"
                disabled={loading}
                onClick={() => loadLive(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-mono ${
                  isDarkMode
                    ? 'border-slate-800 text-cyan-300 hover:border-cyan-500/40'
                    : 'border-slate-300 text-cyan-700 hover:border-cyan-500'
                } disabled:opacity-50`}
              >
                <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
                <span>{loading ? 'Fetching...' : 'Refresh'}</span>
              </button>
            )}
          </div>
        </div>

        {snapshot.errorNote && (
          <div className="text-[11px] font-mono text-amber-400 bg-amber-950/25 border border-amber-500/30 rounded-lg px-3 py-1.5">
            {snapshot.errorNote}
          </div>
        )}

        {/* Planetary Kp Trend Chart */}
        <div
          className={`p-3.5 rounded-xl border ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-2">
            <span>Planetary Geomagnetic Kp Index (0–9 Scale)</span>
            <span>IMF Orientation: {couplingMetrics.southwardCoupling}</span>
          </div>
          <div className="w-full h-44">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={snapshot.kpHistory} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
                <XAxis dataKey="label" stroke={isDarkMode ? '#64748b' : '#475569'} fontSize={10} />
                <YAxis domain={[0, 9]} stroke={isDarkMode ? '#64748b' : '#475569'} fontSize={10} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
                    borderColor: isDarkMode ? '#334155' : '#cbd5e1',
                    fontSize: '11px',
                    fontFamily: 'JetBrains Mono, monospace'
                  }}
                  formatter={(v: any) => [`Kp ${Number(v).toFixed(1)}`, 'Planetary Index']}
                />
                <ReferenceLine y={5} stroke="#f43f5e" strokeDasharray="3 3" />
                <Bar dataKey="kp" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {snapshot.kpHistory.map((entry, idx) => (
                    <Cell key={idx} fill={kpColor(entry.kp)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Telemetry Readouts */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Planetary Kp"
            value={snapshot.kpIndex.toFixed(1)}
            sublabel={snapshot.geomagneticState}
            accentColor={kpColor(snapshot.kpIndex)}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Solar Wind"
            value={snapshot.solarWindSpeedKmS}
            unit="km/s"
            sublabel={`Density ${snapshot.solarWindDensity} p/cm³`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="IMF Bz / Bt"
            value={`${snapshot.imfBzNt > 0 ? '+' : ''}${snapshot.imfBzNt.toFixed(1)}`}
            unit="nT"
            sublabel={`Total Bt ${snapshot.imfBtNt.toFixed(1)} nT`}
            accentColor={snapshot.imfBzNt < -5 ? '#f43f5e' : '#06b6d4'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="HRV Geo-Resilience"
            value={couplingMetrics.autonomicResilience}
            unit="%"
            sublabel={`VLF ${couplingMetrics.vlfPct}% · Sch ${Math.round(alpha.schumannScore)}%`}
            accentColor={couplingMetrics.autonomicResilience >= 65 ? '#10b981' : undefined}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="NOAA SWPC Magnetospheric Telemetry & VLF HRV Chronobiology"
          classicalBody="Queries live public NOAA Space Weather Prediction Center feeds for the 3-hour Planetary Kp geomagnetic disturbance index, DSCOVR/ACE solar wind plasma velocity, and Interplanetary Magnetic Field (IMF Bz). Longitudinal chronobiology cohorts examine whether elevated geomagnetic storms subtly depress nocturnal VLF heart rate variability."
          classicalFormula="G-Scale: Kp < 4 Quiet · Kp = 5 G1 Minor · Kp ≥ 8 G4 Severe · Southward Bz < 0 nT"
          frontierTitle="Heart-Based Resonant Field & Planetary Schumann Coupling"
          frontierBody="Alabdulgader (2026) and HeartMath's Global Coherence Initiative propose that human cardiac autonomic rhythms exhibit weak resonant synchronization with Earth's geomagnetic field lines and the 7.83 Hz Schumann ionospheric cavity—tracking both streams together lets you log personal autonomic stability across quiet and storm days."
          frontierCitation="Alabdulgader (2026) ESMEd Heart-Based Resonant Field Theory · NOAA SWPC · HeartMath GCI"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
