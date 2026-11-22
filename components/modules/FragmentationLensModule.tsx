
import React, { useRef, useEffect, useState } from 'react';
import { Disc, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  pas: number; 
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

export const FragmentationLensModule: React.FC<Props> = ({
  pas, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'PAS' | 'CONT' | null>(null);
  
  const pasRef = useRef(pas);
  pasRef.current = pas;

  useEffect(() => {
    if (isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let rot = 0;
    // Pre-generate deterministic crack geometry so cracks rotate cleanly instead of flickering wildly
    const crackPaths = Array.from({ length: 20 }, (_, i) => {
      const pts: { x: number; y: number }[] = [];
      let currR = 0;
      let currA = (i / 20) * Math.PI * 2;
      let seed = (i + 1) * 9301 + 49297;
      const rand = () => {
        seed = (seed * 9301 + 49297) % 233280;
        return seed / 233280;
      };
      while (currR < 60) {
        currR += 4 + rand() * 8;
        currA += (rand() - 0.5) * 0.45;
        pts.push({ x: Math.cos(currA) * Math.min(60, currR), y: Math.sin(currA) * Math.min(60, currR) });
      }
      return pts;
    });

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
      const cx = w / 2, cy = h / 2;

      ctx.clearRect(0, 0, w, h);
      rot += 0.002;

      const r = 60;
      const grad = ctx.createRadialGradient(safe(cx - 20), safe(cy - 20), 5, safe(cx), safe(cy), r);
      grad.addColorStop(0, '#fff');
      grad.addColorStop(0.5, isDarkMode ? '#334155' : '#cbd5e1');
      grad.addColorStop(1, isDarkMode ? '#0f172a' : '#64748b');

      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(safe(cx), safe(cy), r, 0, Math.PI * 2); ctx.fill();

      const safePas = safeNum(pasRef.current);
      const fractureIntensity = Math.max(0, safePas - 5) / 50;

      if (fractureIntensity > 0) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.globalAlpha = Math.min(1, fractureIntensity * 2);

        const numCracks = Math.min(crackPaths.length, Math.floor(fractureIntensity * 20));
        for (let i = 0; i < numCracks; i++) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          for (const pt of crackPaths[i]) ctx.lineTo(safe(pt.x), safe(pt.y));
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.arc(safe(cx - 25), safe(cy - 25), 5, 0, Math.PI * 2); ctx.fill();

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [isDarkMode, isMinimized, isPowered]);

  const safePas = safeNum(pas);
  const isFragmented = safePas > 20;
  const statusColor = isFragmented ? 'text-red-400' : 'text-emerald-400';
  const continuity = isFragmented ? "FRAGMENTED" : "SMOOTH";

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'PAS') return {
          title: "PAS Score",
          value: `${safePas.toFixed(1)}%`,
          desc: "Percentage of Alternating Segments. Measures how often the heart rate changes direction.",
          insight: safePas > 30 ? "High fragmentation. Rhythm is jagged." : "Low fragmentation. Rhythm is smooth.",
          color: statusColor.replace('text-', '#').replace('red-400', 'ef4444').replace('emerald-400', '34d399')
      };
      if (activeOverlay === 'CONT') return {
          title: "Continuity Rating",
          value: continuity,
          desc: "Qualitative assessment of signal smoothness.",
          insight: "Smooth rhythms indicate coherent autonomic control.",
          color: statusColor.replace('text-', '#').replace('red-400', 'ef4444').replace('emerald-400', '34d399')
      };
      return null;
  };
  const overlay = getOverlayContent();
  
  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Fragmentation Lens" 
      subtitle="Rhythm Continuity"
      icon={<Disc className={isFragmented ? 'text-red-400' : 'text-emerald-400'} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap ${statusColor}`}>{safePas.toFixed(1)}% PAS</span>}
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
              <div onClick={() => setActiveOverlay('PAS')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>PAS Score</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${statusColor}`}>{safePas.toFixed(1)}%</span>
              </div>
              <div onClick={() => setActiveOverlay('CONT')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Continuity</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-sm font-bold ${statusColor} uppercase`}>{continuity}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
