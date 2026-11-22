
import React, { useState } from 'react';
import { Waves, ZapOff, CheckCircle2, AlertOctagon, Activity, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CarrierWaveMetrics } from '../../types';

interface Props {
  metrics: CarrierWaveMetrics;
  mode: any;
  theme: any;
  isDarkMode: boolean;
  // Wrapper Props
  id: string;
  index: number;
  isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

const safeNum = (n: number, fallback = 0) => Number.isFinite(n) && !isNaN(n) ? n : fallback;

export const CarrierWaveModule: React.FC<Props> = ({
  metrics, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'INTEGRITY' | 'AMP' | 'JITTER' | null>(null);

  // SANITIZATION
  const integrity = safeNum(metrics.integrity_score);
  const amplitude = safeNum(metrics.amplitude_mv);
  const jitter = safeNum(metrics.jitter_percent);

  const isBuffering = metrics.status === 'BUFFERING';
  const isLocked = metrics.state === 'LOCKED';
  const isJitter = metrics.state === 'JITTER';
  const isFractured = metrics.state === 'FRACTURED';
  const isEctopic = metrics.status === 'ECTOPIC_IGNORED';

  // State Color Logic
  let color = theme.hex;
  if (isBuffering) color = '#64748b'; // Slate
  else if (isLocked) color = '#2dd4bf'; // Teal
  else if (isJitter) color = '#facc15'; // Yellow
  else if (isFractured) color = '#ef4444'; // Red
  
  if (isEctopic) color = '#94a3b8'; // Grey (Neutral) - Filtered out

  // OVERLAY
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'INTEGRITY') return {
          title: "Signal Integrity",
          value: `${integrity.toFixed(1)}%`,
          desc: "Morphological stability of the QRS complex over time.",
          insight: isLocked 
            ? "Waveform is consistent. Electrical propagation is efficient."
            : "Waveform is changing shape. Indicates electrical instability or noise.",
          color: color
      };
      if (activeOverlay === 'AMP') return {
          title: "Peak Amplitude",
          value: `${amplitude.toFixed(2)} mV`,
          desc: "Voltage of the R-Wave spike.",
          insight: "Consistent amplitude means stable sensor contact and myocardial depolarization.",
          color: '#ffffff'
      };
      if (activeOverlay === 'JITTER') return {
          title: "Amplitude Jitter",
          value: `${jitter.toFixed(1)}%`,
          desc: "Beat-to-beat variation in peak voltage.",
          insight: "High jitter can indicate breathing movement (normal) or loose sensor (artifact).",
          color: jitter > 10 ? '#ef4444' : '#2dd4bf'
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Carrier Wave Integrity" 
      subtitle="Perfusion Bridge Logic"
      icon={<Waves style={{ color }} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
         <div className="flex items-center gap-2">
             {isEctopic ? (
                 <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 animate-pulse">Filtering...</span>
             ) : (
                <div 
                    className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border transition-colors duration-500"
                    style={{ 
                        color: color, 
                        borderColor: `${color}40`, 
                        backgroundColor: `${color}10` 
                    }}
                >
                    {isBuffering ? "NO SIGNAL" : metrics.state}
                </div>
             )}
         </div>
      }
    >
      <div className="relative pt-2">
          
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

          <div className="flex flex-col gap-6">
              
              {/* Top: Metrics Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
                  <div className="space-y-6">
                      <div className="flex justify-between items-end">
                         <div 
                             onClick={() => !isBuffering && setActiveOverlay('INTEGRITY')}
                             className={`flex flex-col cursor-pointer group`}
                         >
                            <div className="flex items-center gap-2">
                                <span className={`text-[9px] ${mode.subtext} font-bold uppercase tracking-widest mt-1 group-hover:text-white`}>Integrity Score</span>
                                {!isBuffering && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                            </div>
                            <span className={`text-5xl font-bold tracking-tighter transition-colors duration-300`} style={{ color }}>
                                {integrity.toFixed(1)}
                            </span>
                         </div>
                         
                         <div 
                             onClick={() => !isBuffering && setActiveOverlay('AMP')}
                             className="text-right cursor-pointer group"
                         >
                             <div className="flex items-baseline justify-end gap-1">
                                <span className={`text-xl font-mono font-bold ${mode.text}`}>{amplitude.toFixed(2)}</span>
                                <span className="text-[9px] text-slate-500">mV</span>
                             </div>
                             <div className="flex items-center justify-end gap-2">
                                {!isBuffering && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                                <span className={`text-[9px] ${mode.muted} font-bold uppercase tracking-widest group-hover:text-white`}>Peak Amplitude</span>
                             </div>
                         </div>
                      </div>

                      {/* Message Box */}
                      <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex items-start gap-3 transition-colors duration-300`} style={{ borderColor: `${color}30` }}>
                          <div className="mt-0.5">
                              {isBuffering ? <Activity size={14} className="text-slate-500 animate-pulse" /> :
                               isLocked ? <CheckCircle2 size={14} style={{ color }} /> : 
                               isFractured ? <ZapOff size={14} style={{ color }} /> : 
                               isEctopic ? <Activity size={14} style={{ color }} /> :
                               <AlertOctagon size={14} style={{ color }} />}
                          </div>
                          <div className="space-y-1">
                              <span className="text-[9px] font-bold uppercase tracking-widest opacity-80" style={{ color }}>
                                  {isBuffering ? "Waiting for Data" : 
                                   isEctopic ? "Ectopic Filter" : 
                                   isLocked ? "Signal Locked" : 
                                   isFractured ? "Signal Fractured" : 
                                   "Jitter Detected"}
                              </span>
                              <p className={`text-[10px] ${mode.subtext} leading-relaxed font-medium`}>
                                  "{metrics.message}"
                              </p>
                          </div>
                      </div>
                  </div>

                  {/* Jitter Bar */}
                  <div 
                      onClick={() => !isBuffering && setActiveOverlay('JITTER')}
                      className="space-y-1 md:self-end cursor-pointer group"
                  >
                     <div className="flex justify-between text-[8px] font-bold uppercase tracking-widest text-slate-500">
                         <div className="flex items-center gap-2">
                             <span className="group-hover:text-white transition-colors">Jitter / Deviation</span>
                             {!isBuffering && <Info size={8} className="opacity-0 group-hover:opacity-100 transition-opacity" />}
                         </div>
                         <span>{jitter.toFixed(1)}%</span>
                     </div>
                     <div className={`h-1 w-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'} rounded-full overflow-hidden`}>
                         <div 
                            className="h-full transition-all duration-300"
                            style={{ width: `${Math.min(100, jitter * 2)}%`, backgroundColor: color }} 
                         />
                     </div>
                  </div>
              </div>

          </div>
      </div>
    </ModuleWrapper>
  );
};
