
import React, { useRef, useEffect, useState } from 'react';
import { Move, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  swayFreq: number;
  accY: number;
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

export const KundaliniModule: React.FC<Props> = ({
  swayFreq, accY, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trailRef = useRef<{x: number, y: number}[]>([]);
  const [activeOverlay, setActiveOverlay] = useState<'FREQ' | 'LOCK' | null>(null);
  const isStandby = swayFreq === 0;

  const stateRef = useRef({ accY, isStandby });
  stateRef.current = { accY, isStandby };

  useEffect(() => {
    if (isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let angle = 0;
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

      ctx.fillStyle = isDarkMode ? 'rgba(2,2,2,0.12)' : 'rgba(15,23,42,0.12)';
      ctx.fillRect(0, 0, w, h);

      angle += 0.05;
      const { accY: curAccY, isStandby: curStandby } = stateRef.current;
      // Subtract ~1G gravity offset when upright so lateral sway stays centered
      const centeredAccY = Math.abs(curAccY) > 0.5 ? curAccY - Math.sign(curAccY) * 0.98 : curAccY;
      const xSway = curAccY !== 0 ? Math.max(-w * 0.4, Math.min(w * 0.4, safe(centeredAccY * 200 + Math.sin(angle) * 20))) : (curStandby ? 0 : Math.sin(angle) * 50);
      const ySway = Math.cos(angle * 0.5) * 30;

      trailRef.current.push({ x: cx + xSway, y: cy + ySway });
      if (trailRef.current.length > 200) trailRef.current.shift();

      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (trailRef.current.length > 0) {
        ctx.moveTo(safe(trailRef.current[0].x), safe(trailRef.current[0].y));
        for (const p of trailRef.current) ctx.lineTo(safe(p.x), safe(p.y));
      }
      ctx.stroke();

      const last = trailRef.current[trailRef.current.length - 1];
      if (last) {
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(safe(last.x), safe(last.y), 4, 0, Math.PI * 2); ctx.fill();
      }

      if (curStandby) {
        ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
        ctx.textAlign = 'center';
        ctx.font = '10px monospace';
        ctx.fillText('NO LATERAL MOTION', cx, h - 20);
      }

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [isDarkMode, isMinimized, isPowered]);

  const safeFreq = safeNum(swayFreq);
  const isLocked = Math.abs(safeFreq - 0.10) < 0.02;
  const lockStatus = isLocked ? 'ENTRAINED' : 'ERRATIC';
  const color = isLocked ? '#a855f7' : '#94a3b8';

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'FREQ') return {
          title: "Sway Frequency",
          value: `${safeFreq.toFixed(2)} Hz`,
          desc: "Lateral oscillation rate of the spine.",
          insight: "Target 0.10Hz to align with breath and heart.",
          color: color
      };
      if (activeOverlay === 'LOCK') return {
          title: "Rhythm Lock",
          value: lockStatus,
          desc: "Synchronization status with the 0.1Hz target.",
          insight: isLocked ? "Perfect spinal resonance." : "Spine is moving too fast or irregularly.",
          color: color
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="The Kundalini Pendulum" 
      subtitle="Spinal Oscillation"
      icon={<Move className="text-purple-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className={`text-[9px] font-bold ${isStandby ? 'text-slate-500' : 'text-purple-400'}`}>{isStandby ? 'STILL' : `Sway: ${safeFreq.toFixed(2)}Hz`}</span>}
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

          <div className={`h-64 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden mb-4`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('FREQ')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Sway Freq</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-purple-400`}>{safeFreq.toFixed(2)} Hz</span>
              </div>
              <div onClick={() => setActiveOverlay('LOCK')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Rhythm Lock</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xs font-bold ${isLocked ? 'text-purple-400' : 'text-slate-500'}`}>{lockStatus}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
