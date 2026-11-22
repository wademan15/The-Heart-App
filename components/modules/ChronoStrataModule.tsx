
import React, { useRef, useEffect, useState } from 'react';
import { Layers, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  d3: number; // 16-32Hz (Noise)
  d4: number; // 8-16Hz (Heart)
  a4: number; // 0-8Hz (Flow)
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

export const ChronoStrataModule: React.FC<Props> = ({
  d3, d4, a4, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'D3' | 'D4' | 'A4' | null>(null);
  
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let time = 0;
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

        ctx.clearRect(0, 0, w, h);
        time += 0.05;

        // Draw Layers
        const drawLayer = (energy: number, color: string, yBase: number, speed: number, layerIndex: number) => {
            ctx.beginPath();
            ctx.moveTo(0, h);
            
            // Logarithmic scaling for visual sanity
            const amp = Math.min(60, Math.log1p(safe(energy)) * 10); 
            
            for(let x=0; x<=w; x+=5) {
                const noise = Math.sin(x * 0.02 + time * speed) * amp + Math.sin(x * 0.05 - time * speed * 0.5) * (amp*0.5);
                ctx.lineTo(safe(x), safe(yBase + noise));
            }
            ctx.lineTo(w, h);
            ctx.lineTo(0, h);
            ctx.fillStyle = color;
            ctx.fill();
            
            // Top Line
            ctx.lineWidth = 2;
            ctx.strokeStyle = 'rgba(255,255,255,0.1)';
            ctx.stroke();
        };

        // Deepest (A4 - Blue - Autonomic)
        // YBase is lower (closer to bottom)
        drawLayer(a4, isDarkMode ? '#1e3a8a' : '#bfdbfe', h * 0.7, 1, 0); 

        // Middle (D4 - Orange - QRS)
        drawLayer(d4, isDarkMode ? '#7c2d12' : '#fdba74', h * 0.5, 2, 1); 

        // Top (D3 - Slate - Noise)
        drawLayer(d3, isDarkMode ? '#334155' : '#94a3b8', h * 0.3, 4, 2); 

        frameId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frameId);
  }, [d3, d4, a4, isDarkMode]);

  const safeD3 = safeNum(d3);
  const safeD4 = safeNum(d4);
  const safeA4 = safeNum(a4);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'D3') return {
          title: "D3 Energy (Noise)",
          value: safeD3.toFixed(0),
          desc: "High-frequency noise (16-32Hz). Often muscle tension (EMG).",
          insight: "Lower is better. High D3 means physical tension.",
          color: "#94a3b8"
      };
      if (activeOverlay === 'D4') return {
          title: "D4 Energy (Heart)",
          value: safeD4.toFixed(0),
          desc: "QRS Complex power (8-16Hz). The main electrical spike.",
          insight: "Consistent D4 indicates strong ventricular depolarization.",
          color: "#f97316"
      };
      if (activeOverlay === 'A4') return {
          title: "A4 Energy (Deep)",
          value: safeA4.toFixed(0),
          desc: "Autonomic baseline (0-8Hz). The slow sway of the system.",
          insight: "High A4 indicates deep reserves.",
          color: "#3b82f6"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Chrono-Strata" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className="text-[9px] font-bold text-slate-400">Wavelet Energies</span>}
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
              <Layers className="text-slate-400" size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Chrono-Strata</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Time-Scale Decomposition</span>
              </div>
            </div>
          </div>

          <div className={`h-40 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden mb-4`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
              <div className="absolute top-2 left-2 text-[8px] text-slate-400 font-mono">D3 (Surface)</div>
              <div className="absolute top-12 left-2 text-[8px] text-orange-400 font-mono">D4 (Heart)</div>
              <div className="absolute bottom-2 left-2 text-[8px] text-blue-400 font-mono">A4 (Deep)</div>
          </div>

          <div className="grid grid-cols-3 gap-2">
              <div onClick={() => setActiveOverlay('D3')} className={`p-2 rounded border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all text-center`}>
                  <span className={`block text-[8px] font-bold uppercase ${mode.muted}`}>D3 Energy</span>
                  <span className="text-sm font-mono font-bold text-slate-400">{safeD3.toFixed(0)}</span>
              </div>
              <div onClick={() => setActiveOverlay('D4')} className={`p-2 rounded border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all text-center`}>
                  <span className={`block text-[8px] font-bold uppercase ${mode.muted}`}>D4 Energy</span>
                  <span className="text-sm font-mono font-bold text-orange-400">{safeD4.toFixed(0)}</span>
              </div>
              <div onClick={() => setActiveOverlay('A4')} className={`p-2 rounded border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all text-center`}>
                  <span className={`block text-[8px] font-bold uppercase ${mode.muted}`}>A4 Energy</span>
                  <span className="text-sm font-mono font-bold text-blue-400">{safeA4.toFixed(0)}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
