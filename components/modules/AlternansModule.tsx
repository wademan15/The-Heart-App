
import React, { useState } from 'react';
import { Activity, AlertTriangle, Info, GitCommit, Zap } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { TWAMetrics } from '../../types';
import { TWAVisualizer } from '../TWAVisualizer';

interface Props {
  metrics: TWAMetrics;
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

export const AlternansModule: React.FC<Props> = ({
  metrics, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'VOLTS' | 'RISK' | 'PARITY' | null>(null);

  const isDanger = metrics.alternansVolts > 10; // >10uV is bad
  const isWarning = metrics.alternansVolts > 5;
  
  const statusColor = isDanger ? '#ef4444' : isWarning ? '#facc15' : '#10b981';
  const statusText = isDanger ? 'ELECTRICAL INSTABILITY' : isWarning ? 'ALTERNANS DETECTED' : 'STABLE REPOLARIZATION';

  // OVERLAY CONTENT
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'VOLTS') return {
          title: "Alternans Voltage",
          value: `${metrics.alternansVolts.toFixed(1)} µV`,
          desc: "The voltage difference between even and odd beats during the T-Wave (Repolarization).",
          insight: "Values > 10µV indicate significant electrical instability and risk of arrhythmia.",
          color: statusColor
      };
      if (activeOverlay === 'RISK') return {
          title: "Arrhythmia Risk",
          value: `${metrics.riskScore.toFixed(0)}%`,
          desc: "Probability of ventricular events based on alternans magnitude and heart rate.",
          insight: "If risk is high, reduce exertion immediately and cool body temperature.",
          color: metrics.riskScore > 50 ? '#ef4444' : '#10b981'
      };
      if (activeOverlay === 'PARITY') return {
          title: "Beat Parity",
          value: metrics.beatParity,
          desc: "Current beat classification (AB-AB Pattern Lock).",
          insight: "Alternans is a 'Period Doubling' bifurcation where the heart toggles between two states.",
          color: "#facc15"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="T-Wave Alternans" 
      subtitle="Repolarization Bifurcation"
      icon={<Activity className={isDanger ? 'text-red-500' : 'text-emerald-500'} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <div 
            className={`px-3 py-1 rounded-full text-[8px] font-bold border ${isDanger ? 'bg-red-500/10 border-red-500/30 text-red-500' : isWarning ? 'bg-yellow-500/10 border-yellow-500/30 text-yellow-500' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'}`}
        >
            {statusText}
        </div>
      }
    >
      <div className="relative">
          
          {/* OVERLAY POPUP */}
          {overlay && (
               <div 
                   className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in zoom-in-95 duration-200 cursor-pointer rounded-xl border border-white/10"
                   onClick={(e) => { e.stopPropagation(); setActiveOverlay(null); }}
               >
                   <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-2">{overlay.title}</span>
                   <span className="text-3xl font-mono font-bold mb-3" style={{ color: overlay.color }}>{overlay.value}</span>
                   <p className="text-xs text-white leading-relaxed mb-2 max-w-[240px]">{overlay.desc}</p>
                   <div className="h-px w-10 bg-white/10 my-2" />
                   <p className="text-[9px] font-medium opacity-80 max-w-[200px]" style={{ color: overlay.color }}>{overlay.insight}</p>
                   <span className="absolute bottom-4 text-[8px] text-slate-600 uppercase tracking-widest">Tap to Close</span>
               </div>
           )}

          {/* VISUALIZER STAGE */}
          <div className={`h-48 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden shadow-inner flex items-center justify-center mb-4 mt-2`}>
              <TWAVisualizer 
                  alternansMicrovolts={metrics.alternansVolts}
                  isDarkMode={isDarkMode}
              />
              
              <div className="absolute top-2 left-2 text-[8px] font-mono text-slate-500 pointer-events-none">
                  T-WAVE MAGNITUDE
              </div>
              <div className="absolute bottom-2 right-2 flex flex-col items-end gap-1 opacity-70">
                  <div className="flex items-center gap-1.5">
                      <div className={`w-1 h-1 rounded-full bg-white shadow-[0_0_5px_white]`} />
                      <span className="text-[7px] font-mono text-slate-400 uppercase">EVEN</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                      <div className={`w-1 h-1 rounded-full ${statusColor.replace('#', 'bg-[') + ']'} shadow-sm`} style={{ backgroundColor: statusColor }} />
                      <span className="text-[7px] font-mono text-slate-400 uppercase">ODD</span>
                  </div>
              </div>
          </div>

          {/* METRICS GRID */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              
              {/* VOLTAGE CARD */}
              <div 
                  onClick={() => setActiveOverlay('VOLTS')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}
              >
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Microvolts</span>
                      <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <div className="flex items-baseline gap-1">
                      <span className={`text-xl font-mono font-bold`} style={{ color: statusColor }}>
                          {metrics.alternansVolts.toFixed(1)}
                      </span>
                      <span className="text-[9px] text-slate-500">µV</span>
                  </div>
              </div>

              {/* RISK CARD */}
              <div 
                  onClick={() => setActiveOverlay('RISK')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}
              >
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Risk Score</span>
                      <AlertTriangle size={10} className={isDanger ? "text-red-500" : "text-slate-500"} />
                  </div>
                  <span className={`text-xl font-mono font-bold ${metrics.riskScore > 50 ? 'text-red-500' : 'text-emerald-400'}`}>
                      {metrics.riskScore.toFixed(0)}%
                  </span>
              </div>

              {/* PARITY CARD */}
              <div 
                  onClick={() => setActiveOverlay('PARITY')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}
              >
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Pattern</span>
                      <GitCommit size={10} className="text-slate-500" />
                  </div>
                  <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">{metrics.beatParity}</span>
                      <div className={`w-1.5 h-1.5 rounded-full ${metrics.beatParity === 'EVEN' ? 'bg-white' : 'bg-slate-600'} transition-colors`} />
                  </div>
              </div>

          </div>
      </div>
    </ModuleWrapper>
  );
};
