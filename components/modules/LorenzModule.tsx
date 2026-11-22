
import React, { useRef, useEffect, useState } from 'react';
import { Orbit, Boxes, Loader2, Info, Move, Layers, MousePointer2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { LorenzMetrics } from '../../types';

interface Props {
  metrics: LorenzMetrics;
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

const BUFFER_TARGET = 100;
const safe = (n: number) => Number.isFinite(n) ? n : 0;
const safeNum = (n: number, fallback = 0) => Number.isFinite(n) && !isNaN(n) ? n : fallback;

export const LorenzModule: React.FC<Props> = ({
  metrics, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rotationRef = useRef({ x: 0.5, y: 0.5 });
  const isDragging = useRef(false);
  const lastMouse = useRef({ x: 0, y: 0 });
  const autoRotateSpeed = useRef({ x: 0.003, y: 0.005 });
  const metricsRef = useRef(metrics);

  useEffect(() => { metricsRef.current = metrics; }, [metrics]);
  
  const [activeOverlay, setActiveOverlay] = useState<'DIM' | 'DEN' | null>(null);
  const pointCount = metrics.points.length;
  const bufferProgress = Math.min(100, (pointCount / BUFFER_TARGET) * 100);
  const isCalibrating = pointCount < 50;

  // Interaction
  const handleDrag = (clientX: number, clientY: number) => {
      const deltaX = clientX - lastMouse.current.x;
      const deltaY = clientY - lastMouse.current.y;
      lastMouse.current = { x: clientX, y: clientY };
      rotationRef.current.y += deltaX * 0.01;
      rotationRef.current.x += deltaY * 0.01;
  };

  useEffect(() => {
      const onGlobalMove = (e: MouseEvent) => { if (isDragging.current) handleDrag(e.clientX, e.clientY); };
      const onGlobalUp = () => { if (isDragging.current) { isDragging.current = false; document.body.style.cursor = ''; } };
      window.addEventListener('mousemove', onGlobalMove);
      window.addEventListener('mouseup', onGlobalUp);
      return () => { window.removeEventListener('mousemove', onGlobalMove); window.removeEventListener('mouseup', onGlobalUp); document.body.style.cursor = ''; };
  }, []);

  const onMouseDown = (e: React.MouseEvent) => { isDragging.current = true; lastMouse.current = { x: e.clientX, y: e.clientY }; document.body.style.cursor = 'grabbing'; };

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
            if (canvas.width !== parent.clientWidth * dpr || canvas.height !== parent.clientHeight * dpr) {
                canvas.width = parent.clientWidth * dpr;
                canvas.height = parent.clientHeight * dpr;
                ctx.scale(dpr, dpr);
            }
        }
        const w = safe(canvas.width / (window.devicePixelRatio || 1));
        const h = safe(canvas.height / (window.devicePixelRatio || 1));
        const cx = w / 2;
        const cy = h / 2;

        ctx.clearRect(0, 0, w, h);

        if (!isDragging.current) {
            rotationRef.current.x += autoRotateSpeed.current.x;
            rotationRef.current.y += autoRotateSpeed.current.y;
        }

        const cosX = Math.cos(rotationRef.current.x);
        const sinX = Math.sin(rotationRef.current.x);
        const cosY = Math.cos(rotationRef.current.y);
        const sinY = Math.sin(rotationRef.current.y);

        const project = (x: number, y: number, z: number) => {
            const x1 = x * cosY - z * sinY;
            const z1 = z * cosY + x * sinY;
            const y2 = y * cosX - z1 * sinX;
            const z2 = z1 * cosX + y * sinX;
            const fov = 400;
            const scale = fov / (fov + z2);
            return { x: safe(cx + x1 * scale), y: safe(cy + y2 * scale), scale: safe(scale) };
        };

        ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 1;
        const gridSize = 100;
        const gridStep = 40;
        const floorY = 100; 

        ctx.beginPath();
        for (let i = -gridSize; i <= gridSize; i += gridStep) {
            const p1 = project(-gridSize, floorY, i);
            const p2 = project(gridSize, floorY, i);
            if (p1.scale > 0 && p2.scale > 0) { ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); }
            const p3 = project(i, floorY, -gridSize);
            const p4 = project(i, floorY, gridSize);
            if (p3.scale > 0 && p4.scale > 0) { ctx.moveTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); }
        }
        ctx.stroke();

        const currentPoints = metricsRef.current.points;
        const pCount = currentPoints.length;
        const scaleFactor = 0.25;
        
        currentPoints.forEach((p, i) => {
            const rx = (p.x - 800) * scaleFactor;
            const ry = (p.y - 800) * scaleFactor;
            const rz = (p.z - 800) * scaleFactor;
            const proj = project(rx, ry, rz);
            const size = Math.max(0.5, 3 * proj.scale);
            const alpha = Math.max(0.1, Math.min(1, proj.scale));
            
            ctx.beginPath();
            ctx.arc(proj.x, proj.y, size, 0, Math.PI * 2);
            
            if (i > pCount - 3) {
                ctx.fillStyle = isDarkMode ? '#facc15' : '#eab308'; 
                ctx.shadowColor = '#facc15';
                ctx.shadowBlur = 15;
            } else {
                ctx.fillStyle = isDarkMode ? `rgba(45, 212, 191, ${alpha})` : `rgba(13, 148, 136, ${alpha})`; 
                ctx.shadowBlur = 0;
            }
            ctx.fill();
            ctx.shadowBlur = 0;
        });

        frameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(frameId);
  }, [isDarkMode]);

  const stateColor = metrics.state === 'FRACTAL' ? '#2dd4bf' : metrics.state === 'LINEAR' ? '#ef4444' : '#facc15';
  const safeDim = safeNum(metrics.dimensionScore);
  const safeDen = safeNum(metrics.coreDensity);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'DIM') return { title: "Fractal Dimension (D2)", value: safeDim.toFixed(2), desc: "Measures the complexity of the chaotic attractor.", insight: safeDim > 1.5 ? "High Complexity. System is resilient." : "Low Dimension. System is rigid (Stress).", color: stateColor };
      if (activeOverlay === 'DEN') return { title: "Core Density", value: safeDen.toFixed(1), desc: "Concentration of points near the attractor's center.", insight: "High density means the system returns quickly to equilibrium.", color: '#facc15' };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Strange Attractor" 
      subtitle="Lorenz Phase Space"
      icon={<Orbit style={{ color: stateColor }} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className="text-[9px] font-bold uppercase tracking-widest whitespace-nowrap" style={{ color: stateColor }}>{metrics.state}</span>}
    >
      <div className="relative">
          {overlay && (
               <div className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in zoom-in-95 duration-200 cursor-pointer rounded-xl border border-white/10" onClick={(e) => { e.stopPropagation(); setActiveOverlay(null); }}>
                   <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-2">{overlay.title}</span>
                   <span className="text-3xl font-mono font-bold mb-3" style={{ color: overlay.color }}>{overlay.value}</span>
                   <p className="text-xs text-white leading-relaxed mb-2 max-w-[240px]">{overlay.desc}</p>
                   <div className="h-px w-10 bg-white/10 my-2" />
                   <p className="text-[9px] font-medium opacity-80 max-w-[200px]" style={{ color: overlay.color }}>{overlay.insight}</p>
                   <span className="absolute bottom-4 text-[8px] text-slate-600 uppercase tracking-widest">Tap to Close</span>
               </div>
           )}

          <div className="flex flex-col gap-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                  <div onClick={() => !isCalibrating && setActiveOverlay('DIM')} className={`flex justify-between items-end bg-white/5 p-4 rounded-xl border border-white/10 h-24 cursor-pointer hover:bg-white/10 transition-all group`}>
                     <div className="flex flex-col">
                        <span className={`text-4xl font-bold tracking-tighter transition-colors duration-300 whitespace-nowrap`} style={{ color: stateColor }}>
                            {isCalibrating ? <span className="text-xl animate-pulse">CALC...</span> : Math.min(3.5, safeDim).toFixed(2)}
                        </span>
                        <div className="flex items-center gap-2 mt-1">
                            <span className={`text-[9px] ${mode.subtext} font-bold uppercase tracking-widest whitespace-nowrap`}>Fractal Dimension</span>
                            <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                     </div>
                     <div className="text-right flex flex-col items-end gap-1" onClick={(e) => { e.stopPropagation(); !isCalibrating && setActiveOverlay('DEN'); }}>
                         <div className="flex items-baseline justify-end gap-1">
                            <span className={`text-xl font-mono font-bold ${mode.text}`}>{safeDen.toFixed(1)}</span>
                            <span className="text-[9px] text-slate-500">den</span>
                         </div>
                         <span className={`text-[9px] ${mode.muted} font-bold uppercase tracking-widest whitespace-nowrap`}>Core Density</span>
                     </div>
                  </div>

                  <div className={`p-4 rounded-xl border border-white/10 bg-white/5 flex items-start gap-3 transition-colors duration-300 h-24`}>
                      <div className="mt-0.5">
                          {metrics.state === 'FRACTAL' ? <Layers size={14} style={{ color: stateColor }} /> : metrics.state === 'LINEAR' ? <Boxes size={14} style={{ color: stateColor }} /> : <Orbit size={14} style={{ color: stateColor }} />}
                      </div>
                      <div className="space-y-1">
                          <span className="text-[9px] font-bold uppercase tracking-widest opacity-80 whitespace-nowrap" style={{ color: stateColor }}>
                              {metrics.state === 'FRACTAL' ? 'Healthy Chaos' : metrics.state === 'LINEAR' ? 'Rigid System' : 'Arrhythmic'}
                          </span>
                          <p className={`text-[10px] ${mode.subtext} leading-relaxed font-medium italic`}>
                              "{metrics.state === 'FRACTAL' ? 'Complex variability detected. System is adaptable.' : 'System lacks complexity or is unstable. Breathe to expand.'}"
                          </p>
                      </div>
                  </div>
              </div>

              <div className={`w-full p-1 rounded-xl border border-white/10 bg-transparent shadow-lg overflow-hidden`}>
                  <div className="flex justify-between items-center px-4 py-2 border-b border-white/10 mb-0">
                     <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted} whitespace-nowrap`}>Phase Space Projection</span>
                     <div className="flex items-center gap-2">
                         <MousePointer2 size={10} className="text-teal-500" />
                         <span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap ${isDarkMode ? 'text-teal-400' : 'text-teal-600'}`}>Interactive 3D</span>
                     </div>
                  </div>
                  
                  <div className="w-full h-[320px] relative group cursor-grab active:cursor-grabbing">
                     <canvas 
                        ref={canvasRef} 
                        className="absolute inset-0 w-full h-full touch-none block"
                        onMouseDown={onMouseDown}
                        onTouchStart={onMouseDown as any}
                      />
                      <div className="absolute bottom-4 right-4 text-[8px] font-mono text-white/30 pointer-events-none whitespace-nowrap">RR(n) vs RR(n+1) vs RR(n+2)</div>
                      {isCalibrating && (
                          <div className="absolute top-4 left-4 flex items-center gap-2 text-[8px] font-bold text-teal-400/80 animate-pulse pointer-events-none bg-black/40 px-3 py-1 rounded-full backdrop-blur-sm">
                              <Loader2 size={10} className="animate-spin" />
                              <span>BUILDING TOPOLOGY...</span>
                          </div>
                      )}
                  </div>

                  <div className="px-4 py-2 border-t border-white/10 bg-black/20 flex items-center gap-3">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted} shrink-0 whitespace-nowrap`}>History Buffer</span>
                      <div className={`flex-1 h-1 ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'} rounded-full overflow-hidden`}>
                          <div className="h-full bg-teal-500 transition-all duration-500" style={{ width: `${bufferProgress}%` }} />
                      </div>
                      <span className={`text-[8px] font-mono ${mode.muted} tabular-nums`}>{pointCount}/{BUFFER_TARGET}</span>
                  </div>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
