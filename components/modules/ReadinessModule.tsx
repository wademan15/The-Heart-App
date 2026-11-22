
import React, { useMemo, useState } from 'react';
import { Gauge, Key, Sliders, AlertTriangle, Loader2, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ReadinessMetrics } from '../../types';
import { FluxString } from '../FluxString';

interface Props {
  metrics: ReadinessMetrics;
  bpm: number;
  mode: any;
  isDarkMode: boolean;
  theme: any;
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

export const ReadinessModule: React.FC<Props> = ({
  metrics, bpm, mode, isDarkMode, theme,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  
  const [manualAlpha, setManualAlpha] = useState<number | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<'ALPHA' | null>(null);
  
  const currentAlpha = manualAlpha !== null ? manualAlpha : metrics.alpha1;

  const state = useMemo(() => {
    const alpha = currentAlpha;
    
    if (alpha < 0.75) {
      return {
        status: "CHAOTIC FLUX",
        color: "#ff0055", // Pink/Red
        advice: "Signal integrity lost. Stop and Recover. Focus on stillness to reorganize the field.",
        labelClass: "text-[#ff0055]"
      };
    } else if (alpha > 1.0) {
      return {
        status: "RIGID FLUX",
        color: "#ffaa00", // Amber/Gold
        advice: "System is locking up. Reduce Intensity. Shake out the tension and lengthen the exhale.",
        labelClass: "text-[#ffaa00]"
      };
    } else {
      return {
        status: "FLOW FLUX",
        color: "#00ffcc", // Teal
        advice: "Perfect variability. Maintain this state. You are embedding efficiently.",
        labelClass: "text-[#00ffcc]"
      };
    }
  }, [currentAlpha]);

  const isBuffering = metrics.statusReason === 'BUFFERING';
  const isNoise = metrics.statusReason === 'NOISE';
  const isActive = metrics.statusReason === 'ACTIVE' || manualAlpha !== null;

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      return {
          title: "DFA Alpha-1",
          value: currentAlpha.toFixed(2),
          unit: "α",
          desc: "Fractal Scaling Exponent. Measures the 'roughness' or self-similarity of your heart rate over time.",
          insight: "1.0 = Pink Noise (Healthy/Fractal). 0.5 = White Noise (Random). 1.5 = Brown Noise (Rigid).",
          color: state.color
      };
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Fractal Readiness" 
      subtitle="DFA Alpha-1 Complexity"
      icon={<Gauge className={isDarkMode ? "text-slate-400" : "text-slate-600"} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <div 
          className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border transition-all"
          style={{ 
            color: isNoise ? '#ef4444' : isBuffering ? '#94a3b8' : state.color, 
            borderColor: isNoise ? '#ef444440' : isBuffering ? '#94a3b840' : `${state.color}40`, 
            backgroundColor: isNoise ? '#ef444410' : isBuffering ? '#94a3b810' : `${state.color}10` 
          }}
        >
          {isNoise ? 'UNSTABLE' : isBuffering ? 'CALIBRATING' : state.status}
        </div>
      }
    >
      <div className="relative pt-2">
          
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

          <div className="flex flex-col items-center gap-6 mb-2">
            
            <div className={`w-full h-40 rounded-xl overflow-hidden border-2 border-white/5 relative`}>
                 <FluxString alpha={isNoise || isBuffering ? 0.5 : currentAlpha} color={isNoise ? '#ef4444' : isBuffering ? '#94a3b8' : state.color} bpm={bpm} />
                 
                 {isBuffering && (
                     <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center gap-3 z-10">
                         <Loader2 className="animate-spin text-slate-400" size={32} />
                         <span className="text-xs font-bold uppercase tracking-widest text-slate-300">Gathering History</span>
                         <div className="w-48 h-1 bg-slate-700 rounded-full overflow-hidden">
                             <div 
                                 className="h-full bg-slate-400 transition-all duration-1000" 
                                 style={{ width: `${Math.min(100, (metrics.bufferSize / 120) * 100)}%` }}
                             />
                         </div>
                         <span className="text-[9px] font-mono text-slate-500">{metrics.bufferSize} / 120 beats</span>
                     </div>
                 )}

                 {isNoise && (
                     <div className="absolute inset-0 bg-red-950/80 backdrop-blur-sm flex flex-col items-center justify-center gap-3 z-10 border border-red-500/20 m-1 rounded-xl">
                         <AlertTriangle className="text-red-500 animate-pulse" size={32} />
                         <span className="text-xs font-bold uppercase tracking-widest text-red-200">Signal Unstable</span>
                         <span className="text-[9px] font-bold uppercase tracking-widest text-red-400">Artifacts: {metrics.artifactPercentage}%</span>
                         <p className="text-[9px] text-red-300/70 max-w-[200px] text-center">Stop moving or check sensor contact. Data integrity compromised.</p>
                     </div>
                 )}
            </div>

            <div className="text-center space-y-2 w-full max-w-lg min-h-[140px] flex flex-col justify-center">
                 {isActive ? (
                    <>
                        <div 
                            onClick={() => setActiveOverlay('ALPHA')}
                            className={`flex justify-center items-baseline gap-2 cursor-pointer hover:opacity-80 transition-opacity`}
                        >
                            <div className={`text-6xl font-bold tracking-tighter transition-colors duration-300 drop-shadow-lg`} style={{ color: state.color }}>
                                {currentAlpha.toFixed(2)}
                            </div>
                            <Info size={12} className={mode.muted} />
                        </div>
                        
                        <div className={`text-xl font-bold uppercase tracking-[0.25em] transition-colors duration-300`} style={{ color: state.color }}>
                            {state.status}
                        </div>

                        <div className={`mt-4 p-4 rounded-xl border border-white/5 bg-white/5 flex items-start gap-3 text-left animate-in slide-in-from-bottom-2`}>
                            <div className="mt-0.5">
                                <Key size={14} style={{ color: state.color }} />
                            </div>
                            <p className={`text-xs font-medium italic leading-relaxed ${mode.text} opacity-80`}>
                                "{state.advice}"
                            </p>
                        </div>
                    </>
                 ) : (
                     <div className="opacity-50 text-sm font-mono uppercase tracking-widest py-8">
                         {isBuffering ? "Calibrating Fractal Baseline..." : "Waiting for Clean Signal..."}
                     </div>
                 )}
            </div>

            <div className={`w-full p-4 rounded-xl border border-white/5 bg-white/5 mt-2`}>
                <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                        <Sliders size={12} className={mode.muted} />
                        <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>
                            Flux Simulation {manualAlpha !== null ? '(Active)' : '(Passthrough)'}
                        </span>
                    </div>
                    {manualAlpha !== null && (
                        <button 
                            onClick={() => setManualAlpha(null)}
                            className="text-[9px] text-red-400 hover:text-red-300 uppercase font-bold tracking-wider"
                        >
                            Reset to Live
                        </button>
                    )}
                </div>
                
                <input 
                    type="range" 
                    min="0.3" 
                    max="1.5" 
                    step="0.01" 
                    value={currentAlpha}
                    onChange={(e) => setManualAlpha(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-current opacity-80 hover:opacity-100 transition-opacity"
                    style={{ color: state.color }} 
                />
                
                <div className="flex justify-between text-[8px] font-mono mt-2 opacity-50 uppercase tracking-widest">
                    <span>0.3 (Entropy)</span>
                    <span>1.0 (Flow)</span>
                    <span>1.5 (Rigid)</span>
                </div>
            </div>

          </div>
      </div>
    </ModuleWrapper>
  );
};
