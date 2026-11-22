
import React, { useState } from 'react';
import { Minus, Zap, Play, Anchor, Sliders, AlertOctagon, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ZeroPointMetrics } from '../../types';
import { GravityWell } from '../GravityWell';

interface Props {
  metrics: ZeroPointMetrics;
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

export const ZeroPointModule: React.FC<Props> = ({
  metrics, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  // Manual Test State
  const [manualRefraction, setManualRefraction] = useState<number | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<'VACUUM' | 'REFRACTION' | null>(null);

  // 1. SIGNAL PROCESSING:
  const refractionScore = manualRefraction !== null ? manualRefraction : metrics.refraction_index;
  const vacuumScore = manualRefraction !== null ? (100 - manualRefraction) : metrics.zero_score;
  
  const radius = Math.max(0, Math.min(100, refractionScore));
  const phase = manualRefraction !== null ? 'MEASURING' : metrics.phase;
  
  const isHighBpm = (metrics.bpm || 0) > 90;
  const isIdle = metrics.status === 'CALIBRATING';

  // State Classification (Lower Refraction is Better)
  let state = metrics.state;
  if (manualRefraction !== null) {
      if (refractionScore <= 10) state = 'ZERO_POINT';       // Perfect
      else if (refractionScore <= 40) state = 'RIPPLES';     // Good
      else state = 'TURBULENCE';                             // Bad
  }

  const isZeroPoint = state === 'ZERO_POINT';
  const isRipples = state === 'RIPPLES';
  const isTurbulence = state === 'TURBULENCE';
  const isEyeOfStorm = state === 'EYE_OF_STORM';
  const isUngrounded = state === 'UNGROUNDED';
  
  // UI Colors
  let uiColor = theme.hex;
  if (isHighBpm) uiColor = '#f97316'; // Orange (Warning)
  else if (isZeroPoint) uiColor = '#facc15'; // Gold (The Goal)
  else if (isRipples) uiColor = '#2dd4bf'; // Teal
  else if (isTurbulence || isUngrounded) uiColor = '#ef4444'; // Red
  else if (isEyeOfStorm) uiColor = '#06b6d4'; // Cyan
  else uiColor = '#94a3b8'; // Grey

  const displayState = isHighBpm ? 'HIGH BPM (GATE)' : isIdle ? 'STANDBY' : state.replace(/_/g, ' ').replace('RIPPLES', 'SIGNAL DRIFT');

  // OVERLAY LOGIC
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'VACUUM') return {
          title: "Vacuum Integrity",
          value: `${safeNum(vacuumScore).toFixed(0)}%`,
          desc: "The depth of silence between your heartbeats. 100% means absolute electrical stillness (Zero Point).",
          insight: "A high vacuum allows the body to reset its electromagnetic field.",
          color: uiColor
      };
      if (activeOverlay === 'REFRACTION') return {
          title: "Refraction Index",
          value: `${safeNum(metrics.noise_level_mv * 1000).toFixed(1)} µV`,
          desc: "The raw noise floor measured in microvolts during the diastole phase.",
          insight: "High refraction means somatic noise (tension/movement) is disrupting the signal.",
          color: '#64748b'
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Zero-Point Stability" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
         <span className="text-[9px] font-bold uppercase tracking-widest whitespace-nowrap" style={{ color: uiColor }}>
            {displayState}
         </span>
      }
    >
      <div className="flex justify-between items-center mb-6">
        <div className="flex items-center gap-3">
          <Zap style={{ color: uiColor }} size={18} />
          <div className="flex flex-col">
            <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>
                Zero-Point ({metrics.mode === 'VELOCITY_GROUND' ? 'Velocity' : 'Vacuum'})
            </span>
            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Deepen the Silence</span>
          </div>
        </div>
        <div 
          className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border transition-colors duration-500 whitespace-nowrap"
          style={{ 
            color: uiColor, 
            borderColor: `${uiColor}40`, 
            backgroundColor: `${uiColor}10` 
          }}
        >
          {displayState}
        </div>
      </div>

      <div className="flex flex-col gap-6 relative">
          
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

          {/* Top: Metrics Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              
              {/* VACUUM CARD */}
              <div 
                  onClick={() => setActiveOverlay('VACUUM')}
                  className={`flex justify-between items-end bg-black/5 p-4 rounded-xl border border-slate-500/10 h-24 cursor-pointer hover:bg-white/5 transition-all group`}
              >
                 <div className="flex flex-col">
                    <span className={`text-4xl font-bold tracking-tighter transition-colors duration-300 whitespace-nowrap`} style={{ color: uiColor }}>
                        {safeNum(vacuumScore).toFixed(0)}%
                    </span>
                    <div className="flex items-center gap-1.5 mt-1">
                        <span className={`text-[9px] ${mode.subtext} font-bold uppercase tracking-widest whitespace-nowrap`}>
                            Vacuum Integrity
                        </span>
                        <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                 </div>
                 
                 {/* REFRACTION SUB-METRIC */}
                 <div className="text-right flex flex-col items-end gap-1" onClick={(e) => { e.stopPropagation(); setActiveOverlay('REFRACTION'); }}>
                     <div className="flex items-baseline justify-end gap-1">
                        <span className={`text-xl font-mono font-bold ${mode.text}`}>{safeNum(metrics.noise_level_mv * 1000).toFixed(1)}</span>
                        <span className="text-[9px] text-slate-500">µV</span>
                     </div>
                     <span className={`text-[9px] ${mode.muted} font-bold uppercase tracking-widest whitespace-nowrap`}>Noise Floor</span>
                     
                     <div className="flex items-center gap-1 mt-1 opacity-50 justify-end">
                         <span className="text-[7px] uppercase tracking-wider whitespace-nowrap">Gate:</span>
                         <span className={`text-[8px] font-bold whitespace-nowrap ${phase === 'REFRACTORY' ? 'text-red-400' : 'text-teal-400'}`}>
                            {phase}
                         </span>
                     </div>
                 </div>
              </div>

              {/* Message Box */}
              <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex items-start gap-3 transition-colors duration-300 h-24`} style={{ borderColor: `${uiColor}30` }}>
                  <div className="mt-0.5">
                      {isHighBpm ? <AlertOctagon size={14} style={{ color: uiColor }} /> :
                       isZeroPoint ? <Minus size={14} style={{ color: uiColor }} /> : 
                       isEyeOfStorm ? <Zap size={14} style={{ color: uiColor }} /> :
                       (isTurbulence || isUngrounded) ? <Anchor size={14} style={{ color: uiColor }} /> : 
                       <Play size={14} style={{ color: uiColor }} />}
                  </div>
                  <div className="space-y-1">
                      <span className="text-[9px] font-bold uppercase tracking-widest opacity-80 whitespace-nowrap" style={{ color: uiColor }}>
                          {isHighBpm ? "Diastole Gated" :
                           isZeroPoint ? "Absolute Vacuum" : 
                           isEyeOfStorm ? "Velocity Grounding" :
                           isRipples ? "Stabilize the Null" : 
                           "Grounding Required"}
                      </span>
                      <p className={`text-[10px] ${mode.subtext} leading-relaxed font-medium italic`}>
                          "{isHighBpm ? "Heart Rate > 90. Silence window too short for measurement." : manualRefraction !== null ? "Simulation Mode Active" : metrics.message}"
                      </p>
                  </div>
              </div>
          </div>

          {/* Bottom: The Gravity Well Visualizer */}
          <div className={`w-full p-1 rounded-xl border ${mode.modalBorder} ${isDarkMode ? 'bg-[#0b0e14]' : 'bg-slate-50'} shadow-lg overflow-hidden`}>
              <div className="flex justify-between items-center px-4 py-2 border-b border-slate-500/10 mb-2">
                 <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted} whitespace-nowrap`}>Gravity Well Visualizer</span>
                 <span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap ${isDarkMode ? 'text-teal-400' : 'text-teal-600'}`}>{isIdle ? 'STANDBY' : 'PHYSICS ENGINE ACTIVE'}</span>
              </div>
              
              <div className="w-full h-[280px]">
                 <GravityWell 
                   orbitRadius={radius}
                   phase={phase}
                   isDarkMode={isDarkMode}
                   lastBeatTimestamp={metrics.lastBeatTimestamp}
                   bpm={metrics.bpm || 60}
                   refractionScore={refractionScore} 
                 />
              </div>
          </div>

          {/* Testing Slider */}
          <div className={`w-full p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
            <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                    <Sliders size={12} className={mode.muted} />
                    <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted} whitespace-nowrap`}>
                        Refraction Sim {manualRefraction !== null ? '(Active)' : '(Passthrough)'}
                    </span>
                </div>
                {manualRefraction !== null && (
                    <button 
                        onClick={() => setManualRefraction(null)}
                        className="text-[9px] text-red-400 hover:text-red-300 uppercase font-bold tracking-wider whitespace-nowrap"
                    >
                        Reset to Live
                    </button>
                )}
            </div>
            
            <input 
                type="range" 
                min="0" 
                max="100" 
                step="1" 
                value={refractionScore}
                onChange={(e) => setManualRefraction(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
            />
            
            <div className="flex justify-between text-[8px] font-mono mt-2 opacity-50 uppercase tracking-widest">
                <span>0 (Silence)</span>
                <span>50</span>
                <span>100 (Noise)</span>
            </div>
        </div>

      </div>
    </ModuleWrapper>
  );
};
