
import React, { useState } from 'react';
import { Sparkles, Waves, Info, Loader2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ChakraIcon } from '../ChakraIcon';
import { ChakraData, ChakraType } from '../../types';

interface Props {
  chakras: ChakraData[];
  mode: any;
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

export const ChakraModule: React.FC<Props> = ({
  chakras, mode, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<ChakraType | null>(null);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      const data = chakras.find(c => c.type === activeOverlay);
      if (!data) return null;

      return {
          title: data.type,
          value: data.metricValue,
          desc: data.description,
          insight: `This energy center resonates at ${data.metricLabel}. High amplitude here indicates strong ${data.type.toLowerCase()} alignment in the autonomic nervous system.`,
          color: data.color
      };
  };

  const overlay = getOverlayContent();
  const isStandby = !chakras || chakras.length === 0;

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Chakra Alignment" 
      subtitle="Just Intonation Series"
      icon={<Sparkles className="text-purple-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <div className="px-3 py-1 bg-purple-500/10 border border-purple-500/20 rounded-full text-[8px] text-purple-400 font-bold uppercase tracking-widest">
            {isStandby ? 'SCANNING' : 'HARMONIC SERIES'}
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

            <div className="space-y-4 pt-2">
            {!isStandby ? chakras.map((chakra) => (
              <div 
                key={chakra.type} 
                onClick={() => setActiveOverlay(activeOverlay === chakra.type ? null : chakra.type)}
                className="flex items-center gap-6 group cursor-pointer p-2 rounded-xl hover:bg-white/5 transition-all"
              >
                <ChakraIcon type={chakra.type} color={chakra.color} size={52} glow={chakra.score > 0.4} />
                <div className="flex-1 space-y-2">
                  <div className="flex justify-between items-end">
                    <div className="flex flex-col">
                        <span className={`text-xs font-bold ${mode.text} uppercase tracking-wider flex items-center gap-2`}>
                            {chakra.type}
                            <Info size={8} className="opacity-0 group-hover:opacity-50 transition-opacity" />
                        </span>
                        <span className={`text-[7px] ${mode.muted} font-mono mt-0.5`}>{chakra.metricLabel}</span>
                    </div>
                    <span className="text-[9px] font-black uppercase tracking-widest" style={{ color: chakra.color }}>{chakra.status}</span>
                  </div>
                  <div className={`h-2 w-full bg-black/20 rounded-full overflow-hidden relative border border-white/5`}>
                    <div 
                      className="h-full transition-all duration-1000 ease-out" 
                      style={{ width: `${chakra.score * 100}%`, backgroundColor: chakra.color, boxShadow: `0 0 12px ${chakra.color}88` }} 
                    />
                  </div>
                  <div className={`flex justify-between text-[8px] ${mode.subtext} font-bold uppercase tracking-widest`}>
                    <span>Contribution</span>
                    <span className={`${mode.muted} font-mono`}>{chakra.metricValue}</span>
                  </div>
                </div>
              </div>
            )) : (
              <div className="py-32 flex flex-col items-center justify-center opacity-40 gap-4">
                <Loader2 className={`animate-spin ${mode.muted}`} size={32} />
                <div className="text-center space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em] block">Scanner Active</span>
                    <span className="text-[8px] font-mono text-slate-500 block">Waiting for Harmonic Series...</span>
                </div>
              </div>
            )}
          </div>
       </div>
    </ModuleWrapper>
  );
};
