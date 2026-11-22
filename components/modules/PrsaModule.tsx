
import React, { useRef, useEffect, useState } from 'react';
import { ShieldCheck, Anchor, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  dc: number; // Deceleration Capacity
  ac: number; // Acceleration Capacity
  curve: number[]; // PRSA Curve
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

export const PrsaModule: React.FC<Props> = ({
  dc, ac, curve, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'DC' | 'AC' | null>(null);

  useEffect(() => {
    if (isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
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

      if (!curve || curve.length < 2) {
        ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
        ctx.textAlign = 'center';
        ctx.font = '10px monospace';
        ctx.fillText('ACCUMULATING DECELERATIONS...', cx, cy);
        return;
      }

      const rawMax = Math.max(...curve);
      const rawMin = Math.min(...curve);
      const pad = Math.max(1, (rawMax - rawMin) * 0.15);
      const maxVal = rawMax + pad;
      const minVal = rawMin - pad;
      const range = maxVal - minVal || 1;
      const step = w / (curve.length - 1);

      ctx.beginPath();
      for (let i = 0; i < curve.length; i++) {
        const x = i * step;
        const normalized = (curve[i] - minVal) / range;
        const y = h - (normalized * (h * 0.8) + h * 0.1);
        if (i === 0) ctx.moveTo(safe(x), safe(y));
        else ctx.lineTo(safe(x), safe(y));
      }

      const slopeColor = dc > 10 ? '#2dd4bf' : dc > 2 ? '#facc15' : '#ef4444';
      ctx.strokeStyle = slopeColor;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.fillStyle = `${slopeColor}20`;
      ctx.fill();

      const anchorIndex = Math.floor(curve.length / 2);
      const anchorX = anchorIndex * step;
      ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(safe(anchorX), 0);
      ctx.lineTo(safe(anchorX), h);
      ctx.stroke();
      ctx.setLineDash([]);

      const anchorY = h - (((curve[anchorIndex] - minVal) / range) * (h * 0.8) + h * 0.1);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(safe(anchorX), safe(anchorY), 4, 0, Math.PI * 2);
      ctx.fill();
    };

    const rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [curve, dc, isDarkMode, isMinimized, isPowered]);

  const safeDc = safeNum(dc);
  const safeAc = safeNum(ac);
  const quality = safeDc > 15 ? 'ELITE PROTECTION' : safeDc > 5 ? 'ACTIVE BRAKING' : 'VAGAL FAILURE';
  const color = safeDc > 15 ? 'text-teal-400' : safeDc > 5 ? 'text-yellow-400' : 'text-red-400';

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'DC') return {
          title: "Deceleration Capacity",
          value: `${safeDc.toFixed(1)} ms`,
          desc: "The Vagal Brake power. Measures the heart's ability to physically slow down.",
          insight: "High DC protects against arrhythmia.",
          color: color.replace('text-', '#').replace('teal-400', '2dd4bf').replace('yellow-400', 'facc15').replace('red-400', 'ef4444')
      };
      if (activeOverlay === 'AC') return {
          title: "Acceleration Capacity",
          value: `${safeAc.toFixed(1)} ms`,
          desc: "Sympathetic recruitment power. Measures the heart's ability to speed up.",
          insight: "AC should be balanced with DC for adaptability.",
          color: "#f43f5e"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="The Vagal Brake" 
      subtitle="Deceleration Capacity (PRSA)"
      icon={<ShieldCheck className={color.replace('text-', 'text-')} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className={`text-[9px] font-bold ${color}`}>DC: {safeDc.toFixed(1)}ms</span>}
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
              <div className="absolute top-2 left-2 flex items-center gap-1 text-[8px] text-slate-500 font-mono">
                  <Anchor size={8} />
                  <span>ANCHOR POINT</span>
              </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('DC')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Decel (DC)</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${color}`}>{safeDc.toFixed(1)}ms</span>
              </div>
              <div onClick={() => setActiveOverlay('AC')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Accel (AC)</span>
                      <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-rose-400`}>{safeAc.toFixed(1)}ms</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
