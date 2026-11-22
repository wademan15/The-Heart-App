
import React, { useRef, useEffect, useState } from 'react';
import { Zap, Activity, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  pepLatency: number; // ms
  ecgBuffer: React.MutableRefObject<{ i: number; v: number }[]>;
  accBuffer: React.MutableRefObject<{ t: number, x: number, y: number, z: number }[]>;
  mode: any;
  theme: any;
  isDarkMode: boolean;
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

export const SparkThudModule: React.FC<Props> = ({
  pepLatency, ecgBuffer, accBuffer, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'PEP' | 'DRIVE' | null>(null);
  const isStandby = pepLatency === 0;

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
      
      const now = Date.now();
      const windowMs = 2000; 
      const startTime = now - windowMs;

      const ecgData = ecgBuffer.current.filter(p => p.i > startTime);
      if (ecgData.length < 2) {
          ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
          ctx.textAlign = 'center';
          ctx.font = '10px monospace';
          ctx.fillText("WAITING FOR SPARK...", w/2, h/4);
      } else {
          ctx.beginPath();
          ctx.strokeStyle = '#facc15'; 
          ctx.lineWidth = 2;
          for(let i=0; i<ecgData.length; i++) {
              const p = ecgData[i];
              const x = ((p.i - startTime) / windowMs) * w;
              const y = (h / 4) - (p.v * (h / 4)); 
              if (i===0) ctx.moveTo(safe(x), safe(y)); else ctx.lineTo(safe(x), safe(y));
          }
          ctx.stroke();
      }

      const accData = accBuffer.current.filter(p => p.t > startTime);
      if (accData.length < 2) {
           ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
           ctx.textAlign = 'center';
           ctx.font = '10px monospace';
           ctx.fillText("WAITING FOR THUD...", w/2, (h/4)*3);
      } else {
          ctx.beginPath();
          ctx.strokeStyle = '#3b82f6'; 
          ctx.lineWidth = 2;
          for(let i=0; i<accData.length; i++) {
              const p = accData[i];
              const x = ((p.t - startTime) / windowMs) * w;
              
              // INTELLIGENT SCALING: Detect if Raw (1000) or SI (1.0)
              let zAC = 0;
              if (p.z > 500) {
                  zAC = p.z - 1000; // Raw Mode
              } else {
                  zAC = (p.z - 1.0) * 1000; // SI Mode (Scale up to match visual range)
              }

              const y = (3 * h / 4) - (zAC / 100) * (h / 4);
              if (i===0) ctx.moveTo(safe(x), safe(y)); else ctx.lineTo(safe(x), safe(y));
          }
          ctx.stroke();
      }

      if (!isStandby) {
          const measureX = w * 0.8;
          ctx.beginPath();
          ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1;
          ctx.moveTo(safe(measureX), h/4);
          ctx.lineTo(safe(measureX), (h/4)*3);
          ctx.stroke();
          ctx.setLineDash([]);
      }

      frameId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frameId);
  }, [pepLatency, ecgBuffer, accBuffer, isDarkMode]);

  const safePep = safeNum(pepLatency);
  const driveState = safePep < 50 ? 'ADRENERGIC' : 'RELAXED';
  const color = safePep < 50 ? '#facc15' : '#3b82f6';

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'PEP') return {
          title: "PEP Latency",
          value: `${safePep.toFixed(0)} ms`,
          desc: "Pre-Ejection Period. Time from electrical spark (Q) to mechanical recoil (B).",
          insight: "Short PEP (<50ms) means high adrenaline/sympathetic drive.",
          color: color
      };
      if (activeOverlay === 'DRIVE') return {
          title: "Drive State",
          value: driveState,
          desc: "Estimated autonomic tone based on electromechanical delay.",
          insight: "Adrenergic state prepares for action. Relaxed state conserves energy.",
          color: color
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="The Spark & The Thud" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
         <span className={`text-[9px] font-bold ${isStandby ? 'text-slate-500' : 'text-blue-400'}`}>
            {isStandby ? 'CALIBRATING' : `PEP: ${safePep.toFixed(0)}ms`}
         </span>
      }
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
              <Zap className="text-yellow-400" size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Pre-Ejection Period</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Sympathetic Latency</span>
              </div>
            </div>
          </div>

          <div className={`h-40 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden shadow-inner mb-4`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
              <div className="absolute top-2 left-2 text-[8px] text-yellow-400 font-mono">ECG (Electrical)</div>
              <div className="absolute bottom-2 left-2 text-[8px] text-blue-400 font-mono">ACC (Mechanical)</div>
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('PEP')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>PEP Latency</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold`} style={{ color }}>{safePep.toFixed(0)} ms</span>
              </div>
              <div onClick={() => setActiveOverlay('DRIVE')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Drive State</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-sm font-bold`} style={{ color }}>{driveState}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
