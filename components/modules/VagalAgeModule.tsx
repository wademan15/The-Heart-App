
import React, { useState } from 'react';
import { Brain, Info, Loader2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { VagalAnalysis } from '../VagalAnalysis';
import { VagalMetrics, VagalVisuals } from '../../types';

interface Props {
  metrics: VagalMetrics;
  visuals: VagalVisuals;
  userAge: number;
  setUserAge: (age: number) => void;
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

export const VagalAgeModule: React.FC<Props> = ({
  metrics, visuals, userAge, setUserAge, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'AGE' | 'SCORE' | null>(null);

  const safeZScore = Number.isFinite(metrics.zScore) ? metrics.zScore : 0;
  const isElite = safeZScore > 0.5;
  const isGood = safeZScore > -0.5;
  const stateColor = isElite ? '#2dd4bf' : isGood ? '#facc15' : '#ef4444';
  
  // SANITIZATION: Default to empty string or known value if state is missing
  const safeState = metrics.state && metrics.state !== 'NaN' ? metrics.state : 'CALIBRATING';
  const displayState = safeState.includes('(') ? safeState.split('(')[0] : safeState;
  
  const isStandby = safeState === 'CALIBRATING' || metrics.physioAge === 0;

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'AGE') return {
          title: "Physiological Age",
          value: Number.isFinite(metrics.physioAge) ? metrics.physioAge.toFixed(1) : '--',
          unit: "yrs",
          desc: "An estimate of your biological age based on Vagal Tone (HRV). Higher vagal tone correlates with younger physiology.",
          insight: metrics.physioAge < userAge 
              ? `You are testing ${ (userAge - metrics.physioAge).toFixed(1) } years younger than your calendar age.`
              : `You are testing ${ (metrics.physioAge - userAge).toFixed(1) } years older. Needs recovery.`,
          color: stateColor
      };
      if (activeOverlay === 'SCORE') return {
          title: "Z-Score (Deviation)",
          value: safeZScore > 0 ? `+${safeZScore.toFixed(2)}` : safeZScore.toFixed(2),
          unit: "σ",
          desc: "How far you are from the population average for your age group.",
          insight: safeZScore > 0.5 
              ? "Elite Status: Top 30% of population." 
              : safeZScore < -0.5 
                  ? "Below Average: Indication of accumulated stress load."
                  : "Average range.",
          color: stateColor
      };
      return null;
  };

  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Bio-Age (Vagal)" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
         <span className={`text-[9px] font-bold uppercase tracking-widest`} style={{ color: stateColor }}>
            AGE: {Number.isFinite(metrics.physioAge) ? metrics.physioAge.toFixed(1) : '--'}
         </span>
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

            <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-3">
                    <Brain style={{ color: stateColor }} size={18} />
                    <div className="flex flex-col">
                        <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Bio-Age Analysis</span>
                        <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>Population Norms (Umetani)</span>
                    </div>
                </div>
                <div 
                   className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border transition-colors duration-500"
                   style={{ color: stateColor, borderColor: `${stateColor}40`, backgroundColor: `${stateColor}10` }}
                >
                  {displayState}
                </div>
            </div>
            
            <div className="relative">
                <VagalAnalysis 
                    metrics={metrics} 
                    visuals={visuals} 
                    userAge={userAge} 
                    setUserAge={setUserAge} 
                    isDarkMode={isDarkMode} 
                    theme={theme} 
                    mode={mode} 
                />
            </div>
        </div>
    </ModuleWrapper>
  );
};
