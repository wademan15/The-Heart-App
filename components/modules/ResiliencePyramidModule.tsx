
import React, { useRef, useEffect, useState } from 'react';
import { Triangle, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  hti: number; // Height (Stress)
  tinn: number; // Width (Resilience)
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

export const ResiliencePyramidModule: React.FC<Props> = ({
  hti, tinn, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'HTI' | 'TINN' | null>(null);

  const metricsRef = useRef({ hti, tinn });
  metricsRef.current = { hti, tinn };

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
      const cx = w / 2;
      const cy = h / 2 + 20;

      ctx.clearRect(0, 0, w, h);
      angle += 0.01;

      const safeTinn = safeNum(metricsRef.current.tinn);
      const safeHti = safeNum(metricsRef.current.hti, 1);

      const baseWidth = Math.min(150, Math.max(20, safeTinn * 0.5));
      const pyramidHeight = Math.min(120, 200 / (safeHti || 1));

      const vertices = [
        { x: 0, y: -pyramidHeight, z: 0 },
        { x: -baseWidth, y: 0, z: -baseWidth },
        { x: baseWidth, y: 0, z: -baseWidth },
        { x: baseWidth, y: 0, z: baseWidth },
        { x: -baseWidth, y: 0, z: baseWidth }
      ];

      const projected = vertices.map(v => {
        const rx = v.x * Math.cos(angle) - v.z * Math.sin(angle);
        const rz = v.z * Math.cos(angle) + v.x * Math.sin(angle);
        const scale = 200 / (200 + rz);
        return {
          x: safe(cx + rx * scale),
          y: safe(cy + v.y * scale)
        };
      });

      const color = safeHti > 15 ? '#22c55e' : '#ef4444';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';

      ctx.beginPath();
      ctx.moveTo(projected[1].x, projected[1].y);
      ctx.lineTo(projected[2].x, projected[2].y);
      ctx.lineTo(projected[3].x, projected[3].y);
      ctx.lineTo(projected[4].x, projected[4].y);
      ctx.closePath();
      ctx.stroke();

      for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.moveTo(projected[0].x, projected[0].y);
        ctx.lineTo(projected[i].x, projected[i].y);
        ctx.stroke();
      }

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [isDarkMode, isMinimized, isPowered]);

  const safeHti = safeNum(hti);
  const safeTinn = safeNum(tinn);
  const statusColor = safeHti > 15 ? 'text-green-400' : 'text-red-400';

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'HTI') return {
          title: "HRV Triangular Index (HTI)",
          value: safeHti.toFixed(1),
          desc: "The ratio of total beats to the peak density of the histogram. Low HTI (Tall Pyramid) indicates rigidity/stress.",
          insight: safeHti > 15 ? "High Resilience. Wide distribution indicates adaptability." : "Low Resilience. Narrow peak indicates stress load.",
          color: statusColor.replace('text-', '#').replace('green-400', '22c55e').replace('red-400', 'ef4444')
      };
      if (activeOverlay === 'TINN') return {
          title: "Triangular Interpolation (TINN)",
          value: `${safeTinn.toFixed(0)} ms`,
          desc: "The base width of your heart rate histogram. Represents total variability range.",
          insight: "Wider base = Greater autonomic reserve.",
          color: "#22c55e"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Geometric Resilience" 
      subtitle="Triangular Index"
      icon={<Triangle className="text-green-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap ${statusColor}`}>HTI: {safeHti.toFixed(1)}</span>}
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
              <div 
                  onClick={() => setActiveOverlay('HTI')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}
              >
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Height (HTI)</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${statusColor}`}>{safeHti.toFixed(1)}</span>
              </div>
              <div 
                  onClick={() => setActiveOverlay('TINN')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}
              >
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Width (TINN)</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-green-400`}>{safeTinn.toFixed(0)}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
