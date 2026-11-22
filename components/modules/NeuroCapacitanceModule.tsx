
import React, { useRef, useEffect, useState } from 'react';
import { Shield, Info, Brain, Zap } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  capacitance: number; 
  state: string; 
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

const safe = (n: number) => Number.isFinite(n) ? n : 0;
const safeNum = (n: number, fallback = 0) => Number.isFinite(n) && !isNaN(n) ? n : fallback;

export const NeuroCapacitanceModule: React.FC<Props> = ({
  capacitance, state, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'CAP' | 'STATE' | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let pulse = 0;
    let frameId: number;

    const render = () => {
      const parent = canvas.parentElement;
      if (parent) {
          const dpr = window.devicePixelRatio || 1;
          canvas.width = parent.clientWidth * dpr;
          canvas.height = parent.clientHeight * dpr;
          ctx.scale(dpr, dpr);
      }
      const w = safe(canvas.width / (window.devicePixelRatio || 1));
      const h = safe(canvas.height / (window.devicePixelRatio || 1));
      const cx = w/2, cy = h/2 + 10;

      ctx.clearRect(0, 0, w, h);
      pulse += 0.05;

      const health = Math.min(100, Math.max(0, safeNum(capacitance))) / 100;
      
      // Draw Silhouette (Abstract Head)
      ctx.fillStyle = isDarkMode ? '#1e293b' : '#cbd5e1';
      ctx.beginPath();
      ctx.arc(cx, cy - 20, 25, 0, Math.PI*2); // Head
      ctx.rect(cx - 25, cy + 5, 50, 40); // Neck/Shoulders
      ctx.fill();

      // Brain/Mind Core
      ctx.fillStyle = health > 0.4 ? '#2dd4bf' : '#ef4444';
      ctx.globalAlpha = 0.2;
      ctx.beginPath();
      ctx.arc(cx, cy - 25, 10, 0, Math.PI*2);
      ctx.fill();
      ctx.globalAlpha = 1.0;

      // Shield Field
      const shieldR = 55 + Math.sin(pulse) * (3 * health);
      const startAngle = Math.PI; // Arch over head
      const endAngle = 2 * Math.PI;
      
      // Color Logic
      let color = '#ef4444'; // Red (Overload)
      if (health > 0.4) color = '#facc15'; // Yellow (Moderate)
      if (health > 0.7) color = '#2dd4bf'; // Teal (Flow)

      ctx.beginPath();
      ctx.arc(safe(cx), safe(cy), safe(shieldR), startAngle, endAngle);
      
      ctx.strokeStyle = color;
      ctx.lineWidth = 3 * health + 1;
      ctx.shadowColor = color;
      ctx.shadowBlur = 15 * health;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Particles (Thoughts)
      if (health < 0.4) {
          // Breach particles
          ctx.strokeStyle = isDarkMode ? '#fff' : '#000';
          ctx.lineWidth = 1;
          for(let i=0; i<3; i++) {
              const ang = -Math.PI/2 + (Math.sin(pulse + i)*0.5);
              const px = cx + Math.cos(ang) * (shieldR - 10);
              const py = cy + Math.sin(ang) * (shieldR - 10);
              ctx.beginPath();
              ctx.moveTo(safe(px), safe(py));
              ctx.lineTo(safe(cx), safe(cy-20));
              ctx.stroke();
          }
      }

      frameId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frameId);
  }, [capacitance, isDarkMode]);

  const safeCap = safeNum(capacitance, 0);
  const isLowReserve = safeCap < 40;
  const statusColor = isLowReserve ? 'text-red-400' : safeCap > 70 ? 'text-cyan-400' : 'text-yellow-400';
  
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'CAP') return {
          title: "Capacitance",
          value: `${safeCap.toFixed(0)}%`,
          desc: "Cognitive Reserve Score. Measures how much 'charge' your nervous system holds.",
          insight: "High capacitance (>70%) means you can handle complex tasks without autonomic drain.",
          color: statusColor.replace('text-', '#').replace('red-400', 'ef4444').replace('cyan-400', '22d3ee').replace('yellow-400', 'facc15')
      };
      if (activeOverlay === 'STATE') return {
          title: "Load State",
          value: state,
          desc: "Current cognitive load classification based on Vagal Tone suppression.",
          insight: state === 'FLOW' ? "Optimal performance zone." : "System overload. Reduce inputs.",
          color: statusColor.replace('text-', '#').replace('red-400', 'ef4444').replace('cyan-400', '22d3ee').replace('yellow-400', 'facc15')
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Neuro-Capacitance" 
      subtitle="Cognitive Reserve"
      icon={<Brain className={isLowReserve ? 'text-red-400' : 'text-cyan-400'} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap ${isLowReserve ? 'text-red-400 animate-pulse' : 'text-cyan-400'}`}>Reserve: {safeCap.toFixed(0)}%</span>}
    >
      <div className="relative">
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

          <div className={`h-40 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden mb-4`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
              <div className="absolute top-2 left-2 flex items-center gap-1">
                 <Shield size={10} className="text-slate-500" />
                 <span className="text-[8px] text-slate-500 font-bold uppercase">CORTEX MONITOR</span>
              </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('CAP')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Capacitance</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${statusColor}`}>{safeCap.toFixed(0)}%</span>
              </div>
              <div onClick={() => setActiveOverlay('STATE')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Load State</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xs font-bold uppercase ${statusColor}`}>{state}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
