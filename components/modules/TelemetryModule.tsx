
import React from 'react';
import { Battery, Thermometer, Signal } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { TelemetryMetrics } from '../../types';

interface Props {
  metrics: TelemetryMetrics;
  mode: any; theme: any; isDarkMode: boolean;
  id: string; index: number; isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

export const TelemetryModule: React.FC<Props> = ({
  metrics, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  return (
    <ModuleWrapper
      id={id} index={index} title="System Telemetry" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      icon={<Battery className="text-slate-400" size={18} />}
      headerContent={<span className="text-[9px] font-bold text-slate-400">H10</span>}
    >
      <div className="grid grid-cols-3 gap-4">
          <div className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col items-center justify-center gap-2`}>
              <Battery className="text-emerald-400" size={18} />
              <span className={`text-xl font-bold ${mode.text}`}>{metrics.batteryLevel}%</span>
              <span className="text-[8px] font-bold uppercase text-slate-500">Power</span>
          </div>
          <div className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col items-center justify-center gap-2`}>
              <Thermometer className="text-orange-400" size={18} />
              <span className={`text-xl font-bold ${mode.text}`}>{metrics.temperature}°C</span>
              <span className="text-[8px] font-bold uppercase text-slate-500">Core Temp</span>
          </div>
          <div className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col items-center justify-center gap-2`}>
              <Signal className="text-blue-400" size={18} />
              <span className={`text-xl font-bold ${mode.text}`}>{metrics.rssi}</span>
              <span className="text-[8px] font-bold uppercase text-slate-500">dBm Signal</span>
          </div>
      </div>
    </ModuleWrapper>
  );
};
