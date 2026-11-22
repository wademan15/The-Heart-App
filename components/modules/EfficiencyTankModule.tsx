
import React, { useRef, useEffect, useState } from 'react';
import { Fuel, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  ve: number; 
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

export const EfficiencyTankModule: React.FC<Props> = ({
  ve, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'VE' | 'YIELD' | null>(null);
  
  const veRef = useRef(ve);
  veRef.current = ve;

  useEffect(() => {
    if (isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let time = 0;
    const bubbles: {x: number, y: number, r: number, s: number}[] = [];
    for (let i = 0; i < 20; i++) bubbles.push({ x: Math.random(), y: Math.random(), r: Math.random(), s: Math.random() });

    const render = () => {
        const parent = canvas.parentElement;
        const dpr = window.devicePixelRatio || 1;
        if (parent) {
            const targetW = Math.max(1, Math.round(parent.clientWidth * dpr));
            const targetH = Math.max(1, Math.round(parent.clientHeight * dpr));
            if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
            }
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const w = safe(canvas.width / dpr);
        const h = safe(canvas.height / dpr);

        ctx.clearRect(0, 0, w, h);
        time += 0.02;

        const safeVe = safeNum(veRef.current);
        const fillLevel = Math.min(1, safeVe * 20);
        const fillHeight = h * fillLevel;
        const topY = h - fillHeight;

        const r = Math.floor(255 - (fillLevel * 255));
        const g = Math.floor(100 + (fillLevel * 155));
        const b = Math.floor(fillLevel * 255);
        const color = `rgba(${r},${g},${b},0.6)`;
        const glowColor = `rgba(${r},${g},${b},1)`;

        ctx.fillStyle = color;
        ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(w, h); ctx.lineTo(w, topY);
        for (let x = w; x >= 0; x -= 5) {
            const y = topY + Math.sin(x * 0.05 + time * 2) * 5;
            ctx.lineTo(safe(x), safe(y));
        }
        ctx.fill();

        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        bubbles.forEach(bub => {
            bub.y -= 0.005 * bub.s;
            if (bub.y < 0) bub.y = 1;
            const bx = bub.x * w;
            const by = h - (bub.y * fillHeight);
            if (by > topY) {
                ctx.beginPath(); ctx.arc(safe(bx), safe(by), bub.r * 3, 0, Math.PI * 2); ctx.fill();
            }
        });

        ctx.shadowBlur = 20; ctx.shadowColor = glowColor; ctx.strokeStyle = glowColor; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, topY);
        for (let x = 0; x <= w; x += 5) {
            const y = topY + Math.sin(x * 0.05 + time * 2) * 5;
            ctx.lineTo(safe(x), safe(y));
        }
        ctx.stroke(); ctx.shadowBlur = 0;

        rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [isDarkMode, isMinimized, isPowered]);

  const safeVe = safeNum(ve);
  const effStatus = safeVe > 0.06 ? 'HIGH EFFICIENCY' : safeVe > 0.03 ? 'MODERATE' : 'INEFFICIENT';
  const effColor = safeVe > 0.06 ? 'text-teal-400' : safeVe > 0.03 ? 'text-yellow-400' : 'text-orange-400';
  const yieldScore = Math.min(100, safeVe * 1500).toFixed(0);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'VE') return {
          title: "Vagal Efficiency (VE)",
          value: safeVe.toFixed(4),
          desc: "The ratio of RMSSD (Vagal Power) to Mean RR (Heart Period).",
          insight: "Higher VE means you get more relaxation per heartbeat. It is the metabolic MPG of your nervous system.",
          color: effColor.replace('text-', '#').replace('teal-400', '2dd4bf').replace('yellow-400', 'facc15').replace('orange-400', 'fb923c')
      };
      if (activeOverlay === 'YIELD') return {
          title: "Yield Score",
          value: `${yieldScore}%`,
          desc: "A qualitative rating of your metabolic efficiency.",
          insight: "Maximize this score by slowing your breathing without increasing heart rate.",
          color: effColor.replace('text-', '#').replace('teal-400', '2dd4bf').replace('yellow-400', 'facc15').replace('orange-400', 'fb923c')
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Efficiency Tank" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap ${effColor}`}>{effStatus}</span>}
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

          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-3">
              <Fuel className={effColor.replace('text-', 'text-')} size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Vagal Efficiency</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Metabolic MPG</span>
              </div>
            </div>
          </div>

          <div className={`h-40 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden mb-4`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('VE')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Vagal Efficiency</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${effColor}`}>{safeVe.toFixed(4)}</span>
              </div>
              <div onClick={() => setActiveOverlay('YIELD')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Yield Score</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${effColor}`}>{yieldScore}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
