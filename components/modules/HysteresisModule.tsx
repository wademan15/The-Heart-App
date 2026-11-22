
import React, { useRef, useEffect, useState } from 'react';
import { RotateCw, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  history: { hr: number, hrv: number }[];
  area?: number;
  elasticity?: number;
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

export const HysteresisModule: React.FC<Props> = ({
  history, area, elasticity, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'AREA' | 'ELASTICITY' | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = safe(canvas.width);
    const h = safe(canvas.height);
    ctx.clearRect(0, 0, w, h);

    if (history.length < 2) return;

    const maxHR = 150, minHR = 40;
    const maxHRV = 200, minHRV = 0; 

    const mapX = (hrv: number) => Math.max(0, Math.min(w, (hrv / maxHRV) * w));
    const mapY = (hr: number) => Math.max(0, Math.min(h, h - ((hr - minHR) / (maxHR - minHR)) * h));

    ctx.beginPath();
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 1.5;
    
    history.forEach((p, i) => {
        const x = safe(mapX(p.hrv));
        const y = safe(mapY(p.hr));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const last = history[history.length - 1];
    const lx = safe(mapX(last.hrv));
    const ly = safe(mapY(last.hr));
    
    ctx.beginPath(); ctx.arc(lx, ly, 4, 0, Math.PI*2); ctx.fillStyle = '#fff'; ctx.fill();

  }, [history]);

  const hysteresisArea = safe(area ?? 0);
  const elasticityVal = safe(elasticity ?? 0);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'AREA') return {
          title: "Hysteresis Area",
          value: hysteresisArea.toFixed(1),
          desc: "The 'cost' of recovery. Larger loop = higher debt.",
          insight: "Minimize the loop area for efficiency.",
          color: "#a855f7"
      };
      if (activeOverlay === 'ELASTICITY') return {
          title: "Elasticity",
          value: elasticityVal.toFixed(2),
          desc: "Slope of the recovery curve.",
          insight: "Higher elasticity means faster bounce back.",
          color: "#a855f7"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Metabolic Hysteresis" 
      subtitle="Energy Cost vs Recovery"
      icon={<RotateCw className="text-purple-500" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className="text-[9px] font-bold text-purple-500">RECOVERY LOOP</span>}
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

          <div className={`h-48 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden flex items-center justify-center mb-4`}>
              <canvas ref={canvasRef} width={300} height={200} className="w-full h-full block" />
              <div className="absolute bottom-2 right-2 text-[8px] text-purple-500/50 font-mono">X: HRV (Energy)</div>
              <div className="absolute top-2 left-2 text-[8px] text-purple-500/50 font-mono">Y: HR (Cost)</div>
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('AREA')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Hysteresis Area</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-purple-400`}>{hysteresisArea.toFixed(1)}</span>
              </div>
              <div onClick={() => setActiveOverlay('ELASTICITY')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Elasticity</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-purple-400`}>{elasticityVal.toFixed(2)}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
