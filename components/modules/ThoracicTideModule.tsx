
import React, { useRef, useEffect, useState } from 'react';
import { Wind, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  mechRespRate: number; // Hz
  accX: number; // Raw Tilt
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

export const ThoracicTideModule: React.FC<Props> = ({
  mechRespRate, accX, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'RATE' | 'DEPTH' | null>(null);
  
  const isStandby = mechRespRate === 0;

  const stateRef = useRef({ accX, isStandby });
  stateRef.current = { accX, isStandby };

  useEffect(() => {
    if (isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let time = 0;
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
      time += 0.05;

      const { accX: curAccX, isStandby: curStandby } = stateRef.current;
      const breath = curAccX !== 0 ? curAccX * 8 : Math.sin(time) * (curStandby ? 0.2 : 1.0);
      const expansion = Math.max(0.4, Math.min(1.8, 1 + breath * 0.2));

      ctx.strokeStyle = isDarkMode ? 'rgba(34, 211, 238, 0.6)' : 'rgba(8, 145, 178, 0.6)';
      ctx.lineWidth = 2;

      for (let i = 0; i < 8; i++) {
        const yOff = (i - 3.5) * 15;
        const rawW = 60 * expansion * (1 - Math.abs(i - 3.5) * 0.1);
        const rawH = 20 * expansion;
        ctx.beginPath();
        ctx.ellipse(safe(cx), safe(cy + yOff), Math.max(0.1, safe(Math.abs(rawW))), Math.max(0.1, safe(Math.abs(rawH))), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.beginPath(); ctx.moveTo(cx, cy - 60); ctx.lineTo(cx, cy + 60); ctx.lineWidth = 4; ctx.stroke();

      if (curStandby) {
        ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('WAITING FOR MOTION', cx, cy + 80);
      }

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [isDarkMode, isMinimized, isPowered]);

  const bpm = safeNum(mechRespRate * 60);
  const depth = safeNum(Math.abs(accX * 100)); // Estimated expansion

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'RATE') return {
          title: "Mechanical Rate",
          value: `${bpm.toFixed(1)} BPM`,
          desc: "Breaths per minute derived from physical chest tilt.",
          insight: Math.abs(bpm - 6) < 1 ? "Resonant Rate. Perfect alignment." : "Breathing too fast or slow for resonance.",
          color: "#22d3ee"
      };
      if (activeOverlay === 'DEPTH') return {
          title: "Expansion Depth",
          value: `${depth.toFixed(1)}%`,
          desc: "Relative magnitude of chest wall movement.",
          insight: "Deeper expansion engages the diaphragm and vagus nerve.",
          color: "#22d3ee"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="The Thoracic Tide" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className={`text-[9px] font-bold ${isStandby ? 'text-slate-500' : 'text-cyan-400'}`}>{isStandby ? 'IDLE' : `${bpm.toFixed(1)} BPM`}</span>}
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
              <Wind className="text-cyan-400" size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Mechanical Respiration</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Chest Wall Expansion</span>
              </div>
            </div>
          </div>

          <div className={`h-64 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden mb-4`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('RATE')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Mech Rate</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-cyan-400`}>{bpm.toFixed(1)} BPM</span>
              </div>
              <div onClick={() => setActiveOverlay('DEPTH')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Expansion</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-cyan-400`}>{depth.toFixed(1)}%</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
