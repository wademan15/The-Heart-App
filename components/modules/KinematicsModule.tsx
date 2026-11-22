
import React, { useRef, useEffect, useState } from 'react';
import { Compass, Waves, Footprints, Info, Move } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { GaitMetrics } from '../../types';

interface Props {
  gait: GaitMetrics;
  postureAngle: number;
  microTremor: number;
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

// --- SUB-VISUALIZERS ---

const PostureVisualizer: React.FC<{ angle: number, isDarkMode: boolean }> = ({ angle, isDarkMode }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const render = () => {
            const w = canvas.width;
            const h = canvas.height;
            const cx = w/2, cy = h/2;
            
            ctx.clearRect(0, 0, w, h);
            const pitch = safe(angle * (Math.PI / 180));
            
            // 3D Block Projection
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(pitch);
            
            const size = Math.min(w, h) * 0.4;
            ctx.fillStyle = '#3b82f6'; ctx.fillRect(-size, -size/2, size*2, size); // Front
            ctx.fillStyle = '#1e3a8a'; ctx.fillRect(-size, size/2, size*2, 10); // Bottom thickness
            
            // Horizon Line
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(-size*1.2, 0); ctx.lineTo(size*1.2, 0); ctx.stroke();
            
            ctx.restore();
            
            // Crosshair
            ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(cx, cy - 20); ctx.lineTo(cx, cy + 20);
            ctx.moveTo(cx - 20, cy); ctx.lineTo(cx + 20, cy);
            ctx.stroke();
        };
        
        // Handle Resize
        const resize = () => {
            const parent = canvas.parentElement;
            if (parent) {
                const dpr = window.devicePixelRatio || 1;
                canvas.width = parent.clientWidth * dpr;
                canvas.height = parent.clientHeight * dpr;
                ctx.scale(dpr, dpr);
                render();
            }
        };
        resize();
        window.addEventListener('resize', resize);
        return () => window.removeEventListener('resize', resize);
    }, [angle, isDarkMode]);

    return <canvas ref={canvasRef} className="w-full h-full block" />;
};

const TremorVisualizer: React.FC<{ tremor: number, isDarkMode: boolean }> = ({ tremor, isDarkMode }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let t = 0;
        let frameId: number;

        const render = () => {
            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);
            t += 0.2;

            const noise = Math.max(1, safe(tremor) * 800);
            
            ctx.beginPath();
            ctx.moveTo(0, h/2);
            for(let x=0; x<w; x+=2) {
                const y = (h/2) + Math.sin(x * 0.1 + t) * 2 + (Math.random() - 0.5) * noise;
                ctx.lineTo(safe(x), safe(y));
            }
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            
            frameId = requestAnimationFrame(render);
        };

        const resize = () => {
            const parent = canvas.parentElement;
            if (parent) {
                const dpr = window.devicePixelRatio || 1;
                canvas.width = parent.clientWidth * dpr;
                canvas.height = parent.clientHeight * dpr;
                ctx.scale(dpr, dpr);
            }
        };
        resize();
        window.addEventListener('resize', resize);
        render(); // Start loop

        return () => {
            window.removeEventListener('resize', resize);
            cancelAnimationFrame(frameId);
        };
    }, [tremor, isDarkMode]);

    return <canvas ref={canvasRef} className="w-full h-full block" />;
};

export const KinematicsModule: React.FC<Props> = ({
  gait, postureAngle, microTremor, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'POSTURE' | 'TREMOR' | 'GAIT' | null>(null);

  // Metrics Processing
  const safeAngle = safeNum(postureAngle);
  const safeTremor = safeNum(microTremor);
  const safeSym = safeNum(gait.symmetryIndex);
  
  const balance = gait.rightImpact / (gait.leftImpact + 0.001); 
  const needleRot = Math.min(45, Math.max(-45, (balance - 1) * 90));

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'POSTURE') return {
          title: "Posture Alignment",
          value: `${safeAngle.toFixed(1)}°`,
          desc: "Vertical deviation (Z-Axis tilt).",
          insight: Math.abs(safeAngle) < 10 ? "Optimal alignment." : "Postural drift detected.",
          color: "#3b82f6"
      };
      if (activeOverlay === 'TREMOR') return {
          title: "Micro-Tremor",
          value: `${safeTremor.toFixed(4)} g`,
          desc: "High-frequency somatic noise floor.",
          insight: safeTremor < 0.005 ? "Deep stillness." : "Muscular tension detected.",
          color: "#22d3ee"
      };
      if (activeOverlay === 'GAIT') return {
          title: "Gait Symmetry",
          value: `${safeSym.toFixed(0)}%`,
          desc: "Left/Right impact balance.",
          insight: safeSym > 90 ? "Balanced gait." : "Asymmetry detected.",
          color: "#34d399"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Kinematics Integration" 
      subtitle="Posture • Tremor • Gait"
      icon={<Move className="text-indigo-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className="text-[9px] font-bold text-slate-400">XYZ MOTION</span>}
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

          <div className="grid grid-cols-2 gap-4 mb-4 h-32">
              {/* POSTURE BLOCK */}
              <div 
                  onClick={() => setActiveOverlay('POSTURE')}
                  className={`rounded-xl border ${mode.modalBorder} ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} relative overflow-hidden cursor-pointer group`}
              >
                  <PostureVisualizer angle={safeAngle} isDarkMode={isDarkMode} />
                  <div className="absolute top-2 left-2 flex items-center gap-1">
                      <Compass size={10} className="text-blue-400" />
                      <span className="text-[8px] font-bold text-blue-400">TILT</span>
                  </div>
                  <div className="absolute bottom-2 right-2 text-xs font-mono font-bold text-white">{safeAngle.toFixed(1)}°</div>
              </div>

              {/* TREMOR BLOCK */}
              <div 
                  onClick={() => setActiveOverlay('TREMOR')}
                  className={`rounded-xl border ${mode.modalBorder} ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} relative overflow-hidden cursor-pointer group`}
              >
                  <TremorVisualizer tremor={safeTremor} isDarkMode={isDarkMode} />
                  <div className="absolute top-2 left-2 flex items-center gap-1">
                      <Waves size={10} className="text-cyan-400" />
                      <span className="text-[8px] font-bold text-cyan-400">NOISE</span>
                  </div>
                  <div className="absolute bottom-2 right-2 text-xs font-mono font-bold text-white">{safeTremor.toFixed(4)}g</div>
              </div>
          </div>

          {/* GAIT BLOCK */}
          <div 
              onClick={() => setActiveOverlay('GAIT')}
              className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}
          >
              <div className="flex justify-between items-center mb-2">
                  <div className="flex items-center gap-2">
                      <Footprints size={12} className="text-emerald-400" />
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Gait Symmetry</span>
                  </div>
                  <span className={`text-xs font-mono font-bold ${safeSym > 90 ? 'text-emerald-400' : 'text-yellow-400'}`}>{safeSym}%</span>
              </div>
              
              <div className="relative h-6 w-full flex items-center justify-center">
                  <div className={`w-full h-1 bg-slate-700 rounded-full relative`}>
                      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 bg-slate-500 rounded-full" />
                      <div 
                        className="absolute left-1/2 top-1/2 w-16 h-0.5 bg-indigo-500 origin-center transition-transform duration-300"
                        style={{ transform: `translate(-50%, -50%) rotate(${needleRot}deg)` }}
                      />
                  </div>
                  <div className="absolute left-0 text-[7px] font-bold text-slate-500 uppercase">L</div>
                  <div className="absolute right-0 text-[7px] font-bold text-slate-500 uppercase">R</div>
              </div>
          </div>

      </div>
    </ModuleWrapper>
  );
};
