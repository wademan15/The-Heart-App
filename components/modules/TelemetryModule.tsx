import React from 'react';
import { Bluetooth, Battery, Activity, Cpu, ShieldCheck, Camera } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { TelemetryMetrics, SimPreset } from '../../types';
import { PolarPmdStats } from '../../services/polarPmd';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface Props {
  metrics: TelemetryMetrics;
  pmdStats?: PolarPmdStats | null;
  isConnected?: boolean;
  isSimulating?: boolean;
  simPreset?: SimPreset;
  sqi?: number;
  artifactPct?: number;
  rrCount?: number;
  bpm?: number;
  isOpticalGateActive?: boolean;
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

const PRESET_LABELS: Record<SimPreset, string> = {
  RESONANCE_FLOW: 'Resonance Flow (0.10 Hz)',
  SYMPATHETIC_SURGE: 'Sympathetic Surge',
  VAGAL_RECOVERY: 'Vagal Recovery',
  DEEP_SYNTROPY: 'Deep Syntropy (Φ)',
};

export const TelemetryModule: React.FC<Props> = ({
  metrics,
  pmdStats,
  isConnected = false,
  isSimulating = false,
  simPreset = 'RESONANCE_FLOW',
  sqi = 100,
  artifactPct = 0,
  rrCount = 0,
  bpm = 0,
  isOpticalGateActive = false,
  isDarkMode = true,
  ...props
}) => {
  const hasWebBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator;

  const sourceLabel = isConnected
    ? pmdStats?.ecgActive || pmdStats?.accActive
      ? `${pmdStats?.deviceName || 'Polar H10'} (PMD)`
      : `${pmdStats?.deviceName || 'BLE HRM Strap'}`
    : isSimulating
    ? `ODE Simulator · ${PRESET_LABELS[simPreset] || simPreset}`
    : isOpticalGateActive
    ? 'Optical Camera PPG'
    : 'Standby (No Stream)';

  const batteryVal =
    pmdStats?.batteryLevel !== null && pmdStats?.batteryLevel !== undefined
      ? `${pmdStats.batteryLevel}`
      : metrics.batteryLevel > 0
      ? `${metrics.batteryLevel}`
      : isSimulating
      ? 'SIM'
      : '--';

  const ecgRateLabel = pmdStats?.ecgActive
    ? `${pmdStats.ecgSampleRate || 130}`
    : isSimulating
    ? '130'
    : '0';

  const accRateLabel = pmdStats?.accActive
    ? `${pmdStats.accSampleRate || 200}`
    : isSimulating
    ? '200'
    : '0';

  const packetsPerSec = pmdStats?.packetsPerSec ?? 0;

  const sqiClamped = Math.max(0, Math.min(100, Math.round(sqi)));
  const sqiColor =
    sqiClamped >= 80
      ? isDarkMode
        ? 'bg-emerald-400'
        : 'bg-emerald-600'
      : sqiClamped >= 50
      ? isDarkMode
        ? 'bg-amber-400'
        : 'bg-amber-500'
      : isDarkMode
      ? 'bg-rose-500'
      : 'bg-rose-600';

  const surfaceClass = isDarkMode
    ? 'bg-slate-900/55 border-slate-800'
    : 'bg-slate-50 border-slate-200';

  return (
    <ModuleWrapper
      title="Hardware & Stream Telemetry"
      subtitle="Polar H10 BLE GATT / PMD Monitor"
      icon={<Bluetooth size={16} />}
      isDarkMode={isDarkMode}
      {...props}
    >
      <div className="flex flex-col gap-3.5">
        {/* Active Acquisition Source Banner */}
        <div className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${surfaceClass}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu
              size={15}
              className={
                isConnected
                  ? isDarkMode
                    ? 'text-cyan-400'
                    : 'text-cyan-700'
                  : isSimulating
                  ? isDarkMode
                    ? 'text-violet-400'
                    : 'text-violet-700'
                  : isDarkMode
                  ? 'text-slate-500'
                  : 'text-slate-400'
              }
            />
            <div className="min-w-0">
              <div className={`text-[10px] font-semibold uppercase tracking-wider ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Acquisition Pipeline
              </div>
              <div className={`text-xs font-bold truncate ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {sourceLabel}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
            <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
              WebBLE:{' '}
              <strong className={hasWebBluetooth ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700') : (isDarkMode ? 'text-amber-400' : 'text-amber-700')}>
                {hasWebBluetooth ? 'READY' : 'UNAVAILABLE'}
              </strong>
            </span>
            {isOpticalGateActive && (
              <span className={`flex items-center gap-1 ${isDarkMode ? 'text-rose-400' : 'text-rose-700'}`}>
                <Camera size={12} /> PPG ON
              </span>
            )}
          </div>
        </div>

        {/* Authentic Metric Readout Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <MetricReadout
            label="BLE Battery"
            value={batteryVal}
            unit={batteryVal !== '--' && batteryVal !== 'SIM' ? '%' : undefined}
            subtext={isConnected ? 'GATT Battery Service' : isSimulating ? 'Synthetic Stream' : 'Awaiting Strap'}
            accentClass={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="ECG Stream Rate"
            value={ecgRateLabel}
            unit="Hz"
            subtext={pmdStats?.ecgActive ? 'PMD 14-bit Raw ECG' : isSimulating ? 'McSharry ODE Synth' : 'Inactive'}
            accentClass={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="ACC Stream Rate"
            value={accRateLabel}
            unit="Hz"
            subtext={pmdStats?.accActive ? 'PMD 3-Axis 8G SCG' : isSimulating ? 'Synthetic SCG' : 'Inactive'}
            accentClass={isDarkMode ? 'text-sky-400' : 'text-sky-700'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Signal Quality"
            value={`${sqiClamped}`}
            unit="%"
            subtext={`Artifacts: ${artifactPct.toFixed(1)}%`}
            accentClass={
              sqiClamped >= 80
                ? isDarkMode
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : isDarkMode
                ? 'text-amber-400'
                : 'text-amber-700'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="PMD Throughput"
            value={isConnected ? `${packetsPerSec}` : isSimulating ? '60' : '0'}
            unit="pkt/s"
            subtext={`RR Window: ${rrCount} beats`}
            accentClass={isDarkMode ? 'text-violet-400' : 'text-violet-700'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Live Heart Rate"
            value={bpm > 0 ? `${Math.round(bpm)}` : '--'}
            unit="bpm"
            subtext={bpm > 0 ? `${Math.round(60000 / Math.max(30, bpm))} ms mean RR` : 'Waiting for R-peak'}
            accentClass={isDarkMode ? 'text-rose-400' : 'text-rose-700'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Signal Integrity Bar */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 ${surfaceClass}`}>
          <div className="flex items-center justify-between text-[11px]">
            <span className={`flex items-center gap-1.5 font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              <ShieldCheck size={13} className={isDarkMode ? 'text-emerald-400' : 'text-emerald-600'} />
              Stream Integrity & Artifact Rejection
            </span>
            <span className={`font-mono tabular-nums font-bold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              SQI {sqiClamped}% · {artifactPct.toFixed(1)}% filtered
            </span>
          </div>
          <div className={`w-full h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className={`h-full transition-all duration-300 ${sqiColor}`}
              style={{ width: `${sqiClamped}%` }}
            />
          </div>
          <div className={`flex items-center justify-between text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="flex items-center gap-1">
              <Battery size={11} />
              Polar H10 exposes Battery, HRM, ECG &amp; ACC via Web Bluetooth (core temp &amp; live RSSI are not exposed by standard GATT).
            </span>
            <span className="flex items-center gap-1 shrink-0 font-mono">
              <Activity size={11} />
              24-bit PMD
            </span>
          </div>
        </div>

        <DualLensPanel
          isDarkMode={isDarkMode}
          classicalTitle="Authentic BLE GATT & PMD Transport"
          classicalText="Monitors real Web Bluetooth GATT streams: Heart Rate Service (0x180D), Battery Service (0x180F), and Polar Measurement Data (PMD) notifications for 130 Hz raw ECG and 200 Hz 3-axis accelerometer frames, with live SQI and ectopic artifact rejection."
          frontierTitle="Hardware-Grounded Bio-Field Fidelity"
          frontierText="High-resolution raw ECG and triaxial SCG capture preserve subtle beat-to-beat phase micro-structure required for HVMB torsion estimates, DFA α₁ criticality, and pre-stimulus anticipation trials."
        />
      </div>
    </ModuleWrapper>
  );
};
