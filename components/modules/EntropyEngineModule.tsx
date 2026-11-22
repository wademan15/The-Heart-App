
import React, { useRef, useEffect, useState } from 'react';
import { Atom, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  sampEn: number;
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

export const EntropyEngineModule: React.FC<Props> = ({
  sampEn, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<{x: number, y: number, vx: number, vy: number}[]>([]);
  const [activeOverlay, setActiveOverlay] = useState<'SAMPEN' | 'STATE' | null>(null);

  useEffect(() => {
    // Init Particles
    if (particlesRef.current.length === 0) {
        for(let i=0; i<50; i++) particlesRef.current.push({x: Math.random()*300, y: Math.random()*150, vx: 0, vy: 0});
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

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

      // Physics: 
      // Low Entropy (<0.5) -> Particles align to grid (Crystal/Ice)
      // High Entropy (>1.5) -> Particles move randomly (Gas)
      
      const safeSampEn = safeNum(sampEn, 1.0);
      const entropy = Math.max(0.1, Math.min(2.5, safeSampEn));
      const chaos = (entropy - 0.5) / 1.5; // -0.3 to 1.3 approx
      
      particlesRef.current.forEach((p, i) => {
          // Target Grid Position
          const cols = 10;
          const col = i % cols;
          const row = Math.floor(i / cols);
          const targetX = (w / cols) * (col + 0.5);
          const targetY = (h / 5) * (row + 0.5);

          if (chaos < 0.2) {
              // Crystallize
              p.vx += (targetX - p.x) * 0.05;
              p.vy += (targetY - p.y) * 0.05;
              p.vx *= 0.8;
              p.vy *= 0.8;
          } else {
              // Gas
              p.vx += (Math.random() - 0.5) * chaos;
              p.vy += (Math.random() - 0.5) * chaos;
              // Bounce
              if (p.x < 0 || p.x > w) p.vx *= -1;
              if (p.y < 0 || p.y > h) p.vy *= -1;
              p.vx *= 0.99;
              p.vy *= 0.99;
          }
          
          p.x += p.vx;
          p.y += p.vy;

          // Draw
          ctx.beginPath();
          ctx.arc(safe(p.x), safe(p.y), 3, 0, Math.PI * 2);
          ctx.fillStyle = chaos < 0.2 ? '#3b82f6' : '#a855f7'; // Blue ice, Violet gas
          ctx.fill();
      });

      frameId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frameId);
  }, [sampEn, isDarkMode]);

  const safeSampEn = safeNum(sampEn, 0);
  const state = safeSampEn < 0.8 ? 'RIGID (ICE)' : safeSampEn > 1.2 ? 'COMPLEX (GAS)' : 'LIQUID';
  const stateColor = safeSampEn > 1.2 ? 'text-purple-400' : 'text-blue-400';

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'SAMPEN') return {
          title: "Sample Entropy",
          value: safeSampEn.toFixed(2),
          desc: "A measure of system complexity. Low = Predictable. High = Chaotic.",
          insight: "A healthy heart is complex (1.0 - 2.0). A sick heart is rigid (<0.8) or random (>2.5).",
          color: safeSampEn > 1.2 ? "#a855f7" : "#3b82f6"
      };
      if (activeOverlay === 'STATE') return {
          title: "System State",
          value: state,
          desc: "Thermodynamic analogy for your heart rhythm.",
          insight: "Ice is frozen stress. Gas is adaptable flow.",
          color: safeSampEn > 1.2 ? "#a855f7" : "#3b82f6"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="The Entropy Engine" 
      subtitle="System Complexity"
      icon={<Atom className="text-purple-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap ${stateColor}`}>{state}</span>}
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
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('SAMPEN')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>SampEn</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${stateColor}`}>{safeSampEn.toFixed(2)}</span>
              </div>
              <div onClick={() => setActiveOverlay('STATE')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>State</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xs font-bold uppercase ${stateColor}`}>{state}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
