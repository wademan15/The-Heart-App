
import React, { useRef, useEffect, useState } from 'react';
import { Sprout, Info, AlertTriangle } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { MSEMetrics } from '../../types';

interface Props {
  mse?: MSEMetrics;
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

export const ResilienceModule: React.FC<Props> = ({
  mse, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'CI' | 'SCALE' | null>(null);

  // Fractal Tree Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;
    let swayPhase = 0;

    const render = () => {
      const parent = canvas.parentElement;
      if (parent) {
          const dpr = window.devicePixelRatio || 1;
          const rect = parent.getBoundingClientRect();
          if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
              canvas.width = rect.width * dpr;
              canvas.height = rect.height * dpr;
              ctx.scale(dpr, dpr);
          }
      }
      
      const w = safe(canvas.width / (window.devicePixelRatio || 1));
      const h = safe(canvas.height / (window.devicePixelRatio || 1));
      const cx = w / 2;
      const cy = h - 10;

      ctx.clearRect(0, 0, w, h);
      
      swayPhase += 0.02;

      // Determine Complexity Level
      // SANITIZATION: Check for existence and finiteness
      const ci = mse && Number.isFinite(mse.complexityIndex) ? mse.complexityIndex : 0;
      const growthFactor = Math.min(1, Math.max(0, ci / 6)); // Normalize to 0-1
      
      // Tree Params
      const maxDepth = Math.floor(2 + (growthFactor * 5)); // Depth 2 to 7
      const branchAngle = (Math.PI / 6) + (Math.sin(swayPhase * 0.5) * 0.05);
      const trunkLen = h * 0.25;
      
      // Color Logic
      const trunkColor = isDarkMode ? '#a16207' : '#78350f'; // Brown
      const leafColor = ci > 4 ? '#22c55e' : ci > 2 ? '#facc15' : '#ef4444'; // Green/Yellow/Red

      const drawBranch = (x: number, y: number, length: number, angle: number, depth: number) => {
          if (depth === 0) return;

          const x2 = x + Math.cos(angle) * length;
          const y2 = y - Math.sin(angle) * length;

          ctx.beginPath();
          ctx.moveTo(safe(x), safe(y));
          ctx.lineTo(safe(x2), safe(y2));
          
          // Style
          ctx.lineWidth = depth;
          ctx.strokeStyle = depth > 1 ? trunkColor : leafColor;
          ctx.stroke();

          // Sway
          const sway = Math.sin(swayPhase + depth) * 0.05;

          drawBranch(x2, y2, length * 0.75, angle - branchAngle + sway, depth - 1);
          drawBranch(x2, y2, length * 0.75, angle + branchAngle + sway, depth - 1);
          
          // Leaves on tips
          if (depth === 1) {
              ctx.fillStyle = leafColor;
              ctx.beginPath();
              ctx.arc(safe(x2), safe(y2), 2 + (growthFactor * 3), 0, Math.PI * 2);
              ctx.fill();
          }
      };

      if (!mse || ci === 0) {
          // Idle / Loading State
          ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
          ctx.textAlign = 'center';
          ctx.font = '10px monospace';
          ctx.fillText("GATHERING COMPLEXITY DATA...", cx, h/2);
      } else {
          // Draw Tree
          drawBranch(cx, cy, trunkLen, Math.PI / 2, maxDepth);
      }

      frameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(frameId);
  }, [mse, isDarkMode]);

  // SANITIZATION: Check for existence before access
  const ci = mse && Number.isFinite(mse.complexityIndex) ? mse.complexityIndex : 0;
  const color = ci > 5 ? 'text-green-400' : ci > 3 ? 'text-yellow-400' : 'text-red-400';

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'CI') return {
          title: "Complexity Index (CI)",
          value: ci.toFixed(2),
          desc: "Area under the Multi-Scale Entropy curve. Measures total system resilience.",
          insight: "Higher complexity means your heart can adapt to stress across multiple time scales.",
          color: color.replace('text-', '#').replace('green-400', '22c55e').replace('yellow-400', 'facc15').replace('red-400', 'ef4444')
      };
      if (activeOverlay === 'SCALE') {
          // SANITIZATION: Ensure array exists and map handles undefined values
          const entropyValues = mse && Array.isArray(mse.entropy) 
              ? mse.entropy.map(e => safeNum(e).toFixed(1)).join(' | ') 
              : '--';
          
          return {
              title: "Multi-Scale Entropy",
              value: entropyValues,
              desc: "Entropy values at Scale 1 through 5.",
              insight: "Scale 1 = Short Term (Vagal). Scale 5 = Long Term (Systemic).",
              color: "#a855f7"
          };
      }
      return null;
  };
  const overlay = getOverlayContent();

  // SANITIZATION: Safe access for Scale 5 entropy
  const scale5Entropy = mse && mse.entropy && mse.entropy.length >= 5 && Number.isFinite(mse.entropy[4]) 
      ? mse.entropy[4].toFixed(2) 
      : '--';

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Fractal Resilience" 
      subtitle="Multi-Scale Entropy"
      icon={<Sprout className={color.replace('text-', 'text-')} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className={`text-[9px] font-bold uppercase tracking-widest ${color}`}>CI: {ci.toFixed(1)}</span>}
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

          <div className={`h-40 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden mb-4 flex items-center justify-center`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
              {!mse && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none opacity-50">
                      <AlertTriangle size={16} className="text-yellow-500 mb-1" />
                      <span className="text-[8px] font-bold text-yellow-500 uppercase tracking-widest">NEEDS 100 BEATS</span>
                  </div>
              )}
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('CI')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Complexity Index</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${color}`}>{ci.toFixed(2)}</span>
              </div>
              <div onClick={() => setActiveOverlay('SCALE')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Scale 5 Entropy</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-purple-400`}>
                      {scale5Entropy}
                  </span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
