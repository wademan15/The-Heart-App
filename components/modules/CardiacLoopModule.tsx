
import React, { useRef, useEffect, useState } from 'react';
import { Activity, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  ecgBuffer: React.MutableRefObject<{ i: number; v: number }[]>;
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

export const CardiacLoopModule: React.FC<Props> = ({
  ecgBuffer, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [vectorMag, setVectorMag] = useState(0);
  const [activeOverlay, setActiveOverlay] = useState<'VEC' | 'TAU' | null>(null);

  const magRef = useRef(0);

  useEffect(() => {
    if (isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const DELAY_SAMPLES = 4; // ~30ms at 130Hz
    const TRAIL_LENGTH = 300; 

    let frameId: number;
    let lastUiSync = 0;

    const render = (now: number) => {
      const parent = canvas.parentElement;
      const dpr = window.devicePixelRatio || 1;
      if (parent) {
          const targetW = Math.round(parent.clientWidth * dpr);
          const targetH = Math.round(parent.clientHeight * dpr);
          if (targetW > 0 && targetH > 0 && (canvas.width !== targetW || canvas.height !== targetH)) {
              canvas.width = targetW;
              canvas.height = targetH;
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          }
      }
      const w = safe(canvas.width / dpr);
      const h = safe(canvas.height / dpr);
      const cx = w / 2, cy = h / 2;

      ctx.fillStyle = isDarkMode ? 'rgba(0,0,0,0.12)' : 'rgba(15,23,42,0.12)';
      ctx.fillRect(0, 0, w, h);

      const data = ecgBuffer.current;
      if (data.length < DELAY_SAMPLES + 10) {
          frameId = requestAnimationFrame(render);
          return;
      }

      const slice = data.slice(-TRAIL_LENGTH);
      
      // Calculate Vector Mag for display (smoothed in ref, synced to React at ~5Hz)
      const latest = slice[slice.length - 1];
      const delayed = slice[slice.length - 1 - DELAY_SAMPLES];
      if (latest && delayed) {
          const mag = Math.sqrt(latest.v * latest.v + delayed.v * delayed.v);
          magRef.current = magRef.current + (mag - magRef.current) * 0.1;
          if (now - lastUiSync > 200) {
              lastUiSync = now;
              setVectorMag(magRef.current);
          }
      }

      ctx.beginPath();
      ctx.strokeStyle = '#2dd4bf'; // Teal
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.shadowBlur = 10;
      ctx.shadowColor = '#2dd4bf';

      for (let i = DELAY_SAMPLES; i < slice.length; i++) {
          const currentV = slice[i].v;
          const delayedV = slice[i - DELAY_SAMPLES].v;
          const scale = 150; 
          const x = cx + (currentV * scale);
          const y = cy - (delayedV * scale); 
          if (i === DELAY_SAMPLES) ctx.moveTo(safe(x), safe(y));
          else ctx.lineTo(safe(x), safe(y));
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      const last = slice[slice.length - 1];
      const prev = slice[slice.length - 1 - DELAY_SAMPLES];
      if (last && prev) {
          const headX = cx + (last.v * 150);
          const headY = cy - (prev.v * 150);
          ctx.beginPath(); ctx.arc(safe(headX), safe(headY), 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      }

      frameId = requestAnimationFrame(render);
    };
    frameId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frameId);
  }, [isDarkMode, ecgBuffer, isMinimized, isPowered]);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'VEC') return {
          title: "Vector Magnitude",
          value: vectorMag.toFixed(3),
          desc: "The strength of the electrical vector in 2D phase space.",
          insight: "Higher magnitude corresponds to stronger ventricular depolarization.",
          color: "#2dd4bf"
      };
      if (activeOverlay === 'TAU') return {
          title: "Tau (Delay)",
          value: "30 ms",
          desc: "The time delay used to embed the ECG signal into 2D space.",
          insight: "A 30ms delay reveals the QRS loop structure.",
          color: "#2dd4bf"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Cardiac Phase Space" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className="text-[9px] font-bold text-teal-400">VECTOR LOOP</span>}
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
              <Activity className="text-teal-400" size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Vectorcardiogram Proxy</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Phase Space: V(t) vs V(t-τ)</span>
              </div>
            </div>
          </div>

          <div className={`h-40 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden flex items-center justify-center mb-4`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('VEC')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Magnitude</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-teal-400`}>{vectorMag.toFixed(2)}</span>
              </div>
              <div onClick={() => setActiveOverlay('TAU')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Tau (Delay)</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-teal-400`}>30ms</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
