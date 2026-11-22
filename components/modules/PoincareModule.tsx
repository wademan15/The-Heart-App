
import React, { useState } from 'react';
import { ScatterChart, Expand, Minimize2, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { PoincareVisualizer } from '../PoincareVisualizer';

interface Props {
  rrIntervals: number[];
  sd1: number;
  sd2: number;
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

export const PoincareModule: React.FC<Props> = ({
  rrIntervals, sd1, sd2, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'SD1' | 'SD2' | 'RATIO' | null>(null);

  // Shape Classification Logic
  let shape = 'CALIBRATING';
  let shapeColor = 'text-slate-500';
  const ratio = sd2 > 0 ? sd1 / sd2 : 0;
  const isStandby = rrIntervals.length < 5;

  if (rrIntervals.length > 20) {
      if (sd1 < 10 && sd2 < 20) {
          shape = 'POINT (RIGID)';
          shapeColor = 'text-red-500';
      } else if (sd1 < 15 && ratio < 0.2) {
          shape = 'STICK (STRESS)';
          shapeColor = 'text-orange-400';
      } else if (sd1 > 40) {
          shape = 'FAN (ELITE)';
          shapeColor = 'text-teal-400';
      } else {
          shape = 'TORPEDO (FLOW)';
          shapeColor = 'text-cyan-400';
      }
  }

  // OVERLAY CONTENT
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'SD1') return {
          title: "SD1 (Width)",
          value: sd1.toFixed(1),
          unit: "ms",
          desc: "The width of the plot perpendicular to the diagonal. Measures short-term variability (pure Vagal Tone).",
          insight: "A wider cloud means better parasympathetic activity.",
          color: "#2dd4bf"
      };
      if (activeOverlay === 'SD2') return {
          title: "SD2 (Length)",
          value: sd2.toFixed(1),
          unit: "ms",
          desc: "The length of the plot along the diagonal. Measures long-term variability (Sympathetic + Vagal).",
          insight: "A longer cloud means good overall autonomic capacity.",
          color: "#818cf8"
      };
      if (activeOverlay === 'RATIO') return {
          title: "SD1/SD2 Ratio",
          value: ratio.toFixed(2),
          unit: "",
          desc: "The balance between short-term and long-term variability. Indicates randomness vs predictability.",
          insight: "A healthy ratio is typically between 0.2 and 0.5. Very low means rigidity.",
          color: "#facc15"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="The Geometry Lens" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className={`text-[9px] font-bold ${shapeColor}`}>{shape}</span>}
    >
      <div className="relative">
          
          {/* OVERLAY POPUP */}
          {overlay && (
               <div 
                   className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in zoom-in-95 duration-200 cursor-pointer rounded-xl border border-white/10"
                   onClick={(e) => { e.stopPropagation(); setActiveOverlay(null); }}
               >
                   <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-2">{overlay.title}</span>
                   <div className="flex items-baseline gap-2 mb-3">
                       <span className="text-3xl font-mono font-bold" style={{ color: overlay.color }}>{overlay.value}</span>
                       <span className="text-xs font-bold text-slate-500">{overlay.unit}</span>
                   </div>
                   <p className="text-xs text-white leading-relaxed mb-2 max-w-[240px]">{overlay.desc}</p>
                   <div className="h-px w-10 bg-white/10 my-2" />
                   <p className="text-[9px] font-medium opacity-80 max-w-[200px]" style={{ color: overlay.color }}>{overlay.insight}</p>
                   <span className="absolute bottom-4 text-[8px] text-slate-600 uppercase tracking-widest">Tap to Close</span>
               </div>
           )}

          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-3">
              <ScatterChart className={shapeColor.replace('text-','text-')} size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>The Geometry Lens</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>Poincaré Phase Space</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4">
              {/* Main Visualizer Stage */}
              <div className={`aspect-square w-full ${isDarkMode ? 'bg-[#0b0e14]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden shadow-inner flex items-center justify-center`}>
                  <PoincareVisualizer 
                      rrIntervals={rrIntervals} 
                      sd1={sd1} 
                      sd2={sd2} 
                      isDarkMode={isDarkMode} 
                  />
                  
                  {isStandby && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none opacity-50">
                          <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">Collecting Points...</span>
                      </div>
                  )}

                  <div className="absolute top-2 left-2 text-[8px] font-mono text-slate-500">
                      RR(n+1)
                  </div>
                  <div className="absolute bottom-2 right-2 text-[8px] font-mono text-slate-500">
                      RR(n)
                  </div>
              </div>

              {/* Metrics Row */}
              <div className="grid grid-cols-2 gap-4">
                  <div 
                      onClick={() => !isStandby && setActiveOverlay('SD1')}
                      className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-center cursor-pointer hover:bg-white/5 transition-all`}
                  >
                      <div className="flex justify-between items-center mb-1">
                          <div className="flex items-center gap-2">
                              <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Vagal Width (SD1)</span>
                              {!isStandby && <Info size={8} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                          </div>
                      </div>
                      <span className={`text-2xl font-mono font-bold ${mode.text} tracking-tighter`}>
                          {sd1.toFixed(1)} <span className="text-xs text-slate-500 font-normal">ms</span>
                      </span>
                  </div>
                  
                  <div 
                      onClick={() => !isStandby && setActiveOverlay('SD2')}
                      className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-center cursor-pointer hover:bg-white/5 transition-all`}
                  >
                      <div className="flex justify-between items-center mb-1">
                          <div className="flex items-center gap-2">
                              <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Total Length (SD2)</span>
                              {!isStandby && <Info size={8} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                          </div>
                      </div>
                      <span className={`text-2xl font-mono font-bold ${mode.text} tracking-tighter`}>
                          {sd2.toFixed(1)} <span className="text-xs text-slate-500 font-normal">ms</span>
                      </span>
                  </div>
              </div>
              
              <div 
                  onClick={() => !isStandby && setActiveOverlay('RATIO')}
                  className={`text-[9px] text-center ${mode.muted} font-mono mt-1 cursor-pointer hover:text-white transition-colors`}
              >
                  Ratio: {ratio.toFixed(2)}
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
