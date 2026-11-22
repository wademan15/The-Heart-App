
import React, { useState } from 'react';
import { Sparkles, Infinity, Network, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { RecursionMetrics } from '../../types';
import { PhiSpiral } from '../PhiSpiral';

interface Props {
  metrics: RecursionMetrics;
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

export const RecursionModule: React.FC<Props> = ({
  metrics, mode, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'FUND' | 'PHI' | null>(null);
  
  const isStandby = metrics.fundamentalFreq === 0;
  const phiDeviation = Math.abs(metrics.internal.phiRatio - 1.618);
  const alignmentQuality = Math.max(0, 100 - (phiDeviation * 200)); 

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'FUND') return {
          title: "Fundamental Frequency",
          value: metrics.fundamentalFreq.toFixed(3),
          unit: "Hz",
          desc: "The base rhythm of your heart rate variability. This is the carrier wave for all higher harmonics.",
          insight: "A stable fundamental (usually ~0.1Hz) is required before recursion can occur.",
          color: "#a855f7"
      };
      if (activeOverlay === 'PHI') return {
          title: "Golden Mean Ratio",
          value: metrics.internal.phiRatio.toFixed(4),
          unit: ": 1",
          desc: "The ratio between the fundamental frequency and its first harmonic overtone.",
          insight: metrics.isCoherent 
              ? "PERFECT: 1.618 (Phi). Your harmonics are cascading non-destructively (Implosion)."
              : `DRIFT: ${phiDeviation.toFixed(3)} deviation. Waves are colliding rather than nesting.`,
          color: metrics.isCoherent ? "#facc15" : "#ef4444"
      };
      return null;
  };

  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Harmonic Recursion" 
      subtitle="Golden Ratio (Φ) Implosion"
      icon={<Infinity className="text-purple-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <div className="flex items-center gap-2">
            <span className={`text-[9px] font-bold uppercase tracking-widest ${isStandby ? 'text-slate-500' : metrics.isCoherent ? 'text-purple-400' : 'text-slate-500'}`}>
                {isStandby ? 'CALIBRATING' : metrics.isCoherent ? 'IMPLOSIVE' : 'DIVERGENT'}
            </span>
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

          <div className="flex flex-col md:flex-row gap-6 md:h-64">
              
              {/* Left: Metrics */}
              <div className="w-full md:w-1/3 flex flex-col gap-4 justify-center">
                  <div 
                      onClick={() => !isStandby && setActiveOverlay('FUND')}
                      className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all group relative`}
                  >
                      <span className={`text-[8px] ${mode.muted} uppercase tracking-widest font-bold block mb-1`}>Fundamental</span>
                      <div className="flex items-baseline gap-1">
                          <span className={`text-2xl font-bold ${isStandby ? 'text-slate-600' : mode.text} tracking-tighter`}>
                              {isStandby ? '--' : metrics.fundamentalFreq.toFixed(3)}
                          </span>
                          <span className={`text-[10px] ${mode.muted}`}>Hz</span>
                      </div>
                      {!isStandby && <Info size={12} className="absolute top-4 right-4 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                  </div>

                  <div 
                      onClick={() => !isStandby && setActiveOverlay('PHI')}
                      className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all group relative`}
                  >
                      <span className={`text-[8px] ${mode.muted} uppercase tracking-widest font-bold block mb-1`}>Measured Ratio</span>
                      <div className="flex items-baseline gap-1">
                          <span className={`text-2xl font-bold tracking-tighter ${isStandby ? 'text-slate-600' : metrics.isCoherent ? 'text-yellow-400' : 'text-red-400'}`}>
                              {isStandby ? '--' : metrics.internal.phiRatio.toFixed(4)}
                          </span>
                          <span className={`text-[10px] ${mode.muted}`}>: 1</span>
                      </div>
                      <div className="w-full bg-slate-800 h-1 mt-2 rounded-full overflow-hidden">
                          <div className="h-full bg-purple-500 transition-all duration-500" style={{ width: isStandby ? '0%' : `${Math.min(100, alignmentQuality)}%` }} />
                      </div>
                      <span className={`text-[7px] ${mode.muted} mt-1 block text-right`}>Target: 1.618</span>
                      {!isStandby && <Info size={12} className="absolute top-4 right-4 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                  </div>
              </div>

              {/* Right: Visualizer */}
              <div className={`flex-1 h-64 md:h-auto rounded-xl border ${mode.modalBorder} ${isDarkMode ? 'bg-[#050505]' : 'bg-slate-50'} relative overflow-hidden shadow-inner flex items-center justify-center`}>
                  {isStandby ? (
                      <div className="flex flex-col items-center opacity-30 text-center">
                          <Infinity size={48} className="text-slate-600 mb-2 animate-pulse" />
                          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Awaiting Harmonic Lock</span>
                      </div>
                  ) : (
                      <>
                          <PhiSpiral 
                              metrics={metrics} 
                              isDarkMode={isDarkMode} 
                              color={metrics.isCoherent ? '#a855f7' : '#64748b'} 
                          />
                          <div className="absolute bottom-3 left-3 flex items-center gap-2 opacity-60 pointer-events-none">
                              <Network size={10} className={mode.muted} />
                              <span className={`text-[8px] font-mono uppercase tracking-widest ${mode.muted}`}>
                                  Phase-Conjugate Map
                              </span>
                          </div>
                      </>
                  )}
              </div>
          </div>
          
          {!isStandby && (
              <div className={`mt-4 flex items-center gap-3 p-3 rounded-xl border ${mode.modalBorder} ${isDarkMode ? 'bg-purple-900/10' : 'bg-purple-50'}`}>
                  <Sparkles size={14} className="text-purple-400 shrink-0" />
                  <p className={`text-[10px] ${mode.subtext} leading-relaxed`}>
                      <strong>Implosion Physics:</strong> Coherence is achieved when harmonics align to the Golden Mean (Φ), allowing waves to collapse non-destructively toward the center (Negentropy).
                  </p>
              </div>
          )}
      </div>
    </ModuleWrapper>
  );
};
