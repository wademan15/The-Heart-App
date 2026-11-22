
import React, { useRef, useEffect, useState } from 'react';
import { Sigma, BarChart3, TrendingUp, AlertTriangle, Info, Mountain, ArrowRightLeft } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  skew: number;
  kurt: number;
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

export const SkewnessTopologyModule: React.FC<Props> = ({
  skew, kurt, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'SKEW' | 'KURT' | 'SHAPE' | null>(null);

  const safeSkew = safeNum(skew);
  const safeKurt = safeNum(kurt);

  // Interpretation Logic
  const isLeptokurtic = safeKurt > 3; // Sharp peak, fat tails
  const isPlatykurtic = safeKurt < 3; // Flat peak, thin tails
  const shapeClass = isLeptokurtic ? 'LEPTOKURTIC (SPIKY)' : isPlatykurtic ? 'PLATYKURTIC (FLAT)' : 'MESOKURTIC (NORMAL)';
  const shapeColor = isLeptokurtic ? '#facc15' : isPlatykurtic ? '#38bdf8' : '#2dd4bf';

  // Skew Logic
  const skewDir = safeSkew > 0.5 ? 'POSITIVE (RIGHT)' : safeSkew < -0.5 ? 'NEGATIVE (LEFT)' : 'SYMMETRICAL';
  const skewColor = Math.abs(safeSkew) > 1 ? '#ef4444' : '#2dd4bf';

  // --- RENDER LOOP ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rot = 0;
    let frameId: number;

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
      const cx = w/2, cy = h/2 + 20;

      ctx.clearRect(0, 0, w, h);
      rot += 0.003;

      const gridSize = 24;
      const step = 15;
      
      // Dynamic Visual Parameters
      // Scale height by Kurtosis (Peakiness)
      const heightScale = 50 + (Math.min(10, Math.max(0, safeKurt)) * 20); 
      // Shift center by Skewness
      const xShift = Math.max(-10, Math.min(10, safeSkew * 5));

      // Draw Mesh
      ctx.lineWidth = 1;

      for (let z = -gridSize; z <= gridSize; z++) {
          ctx.beginPath();
          let firstPoint = true;
          
          for (let x = -gridSize; x <= gridSize; x++) {
              // Gaussian Surface Formula
              // z is time/depth, x is variability
              const dist = Math.sqrt(Math.pow(x - xShift, 2) + Math.pow(z, 2));
              
              // Kurtosis affects the width of the bell (denominator)
              // Higher Kurtosis = Narrower Bell
              const widthFactor = Math.max(2, 20 - safeKurt); 
              const yVal = heightScale * Math.exp(-(Math.pow(dist, 2)) / widthFactor);
              
              // 3D Projection
              const px = x * step;
              const pz = z * step;
              
              const rx = px * Math.cos(rot) - pz * Math.sin(rot);
              const rz = px * Math.sin(rot) + pz * Math.cos(rot);
              
              const fov = 500;
              const projScale = fov / (fov + rz + 300);
              const sx = cx + rx * projScale;
              const sy = cy - yVal * projScale; // Up is negative Y
              
              if (firstPoint) {
                  ctx.moveTo(safe(sx), safe(sy));
                  firstPoint = false;
              } else {
                  ctx.lineTo(safe(sx), safe(sy));
              }
          }
          
          // Gradient Stroke based on height/z
          const depthAlpha = 1 - (Math.abs(z) / gridSize);
          ctx.strokeStyle = isDarkMode 
            ? `rgba(34, 211, 238, ${safe(depthAlpha * 0.6)})` 
            : `rgba(8, 145, 178, ${safe(depthAlpha * 0.6)})`;
            
          ctx.stroke();
      }
      
      // Draw Central Axis Line
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - heightScale);
      ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      frameId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frameId);
  }, [skew, kurt, isDarkMode]);

  // --- OVERLAY CONTENT ---
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      
      if (activeOverlay === 'SKEW') {
          return {
              title: "Skewness (Asymmetry)",
              value: safeSkew.toFixed(3),
              desc: "Measures the lack of symmetry in your heart rhythm distribution.",
              insight: safeSkew > 0 
                  ? "Positive Skew: Tail on the right. Occasional very long intervals (pauses/recovery)." 
                  : safeSkew < 0 
                      ? "Negative Skew: Tail on the left. Occasional very short intervals (stress spikes)."
                      : "Perfectly Symmetrical (Gaussian).",
              color: skewColor
          };
      }
      if (activeOverlay === 'KURT') {
          return {
              title: "Kurtosis (Peakedness)",
              value: safeKurt.toFixed(3),
              desc: "Measures the 'heaviness' of the tails relative to the center.",
              insight: isLeptokurtic
                  ? "Leptokurtic (>3): Sharp peak, fat tails. Indicates a rigid rhythm prone to sudden, extreme outliers (Black Swans)."
                  : "Platykurtic (<3): Flat peak, thin tails. Indicates consistent, uniform variability without extremes.",
              color: shapeColor
          };
      }
      if (activeOverlay === 'SHAPE') {
          return {
              title: "Distribution Topology",
              value: shapeClass.split('(')[0],
              desc: "The overall shape class of your HRV histogram.",
              insight: isLeptokurtic 
                  ? "System is rigid. High probability of extreme events. Needs relaxation to broaden the base."
                  : "System is flexible (or flat). A wider distribution implies better adaptability to stress.",
              color: shapeColor
          };
      }
      return null;
  };

  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Statistical Topology" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap`} style={{ color: shapeColor }}>{shapeClass.split(' ')[0]}</span>}
    >
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-3">
          <Sigma className="text-teal-400" size={18} />
          <div className="flex flex-col">
            <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Statistical Topology</span>
            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Moment Analysis (3rd & 4th)</span>
          </div>
        </div>
        <div className={`px-2 py-1 rounded border text-[8px] font-bold uppercase tracking-widest`} style={{ color: shapeColor, borderColor: `${shapeColor}40`, backgroundColor: `${shapeColor}10` }}>
            {shapeClass.split(' ')[0]}
        </div>
      </div>

      <div className="flex flex-col gap-4">
          
          {/* VISUALIZER STAGE */}
          <div className={`relative h-48 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} overflow-hidden shadow-inner flex items-center justify-center group`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
              
              <div className="absolute top-2 left-2 text-[8px] font-mono text-teal-500/50 pointer-events-none">
                  f(x) = Gaussian(μ, σ)
              </div>

              {/* OVERLAY POPUP */}
              {overlay && (
                   <div 
                       className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in zoom-in-95 duration-200 cursor-pointer"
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
          </div>

          {/* METRICS GRID */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              
              {/* SKEW CARD */}
              <div 
                  onClick={() => setActiveOverlay(activeOverlay === 'SKEW' ? null : 'SKEW')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-between cursor-pointer hover:bg-white/5 transition-all ${activeOverlay === 'SKEW' ? 'ring-1 ring-white/20' : ''}`}
              >
                  <div className="flex items-center gap-2 mb-1">
                      <ArrowRightLeft size={12} style={{ color: skewColor }} />
                      <span className={`text-[8px] font-bold uppercase ${mode.muted}`}>Skewness</span>
                  </div>
                  <span className={`text-xl font-mono font-bold tracking-tighter`} style={{ color: skewColor }}>
                      {safeSkew.toFixed(3)}
                  </span>
                  <span className="text-[7px] text-slate-500 uppercase font-bold mt-1">{skewDir.split(' ')[0]}</span>
              </div>

              {/* KURTOSIS CARD */}
              <div 
                  onClick={() => setActiveOverlay(activeOverlay === 'KURT' ? null : 'KURT')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-between cursor-pointer hover:bg-white/5 transition-all ${activeOverlay === 'KURT' ? 'ring-1 ring-white/20' : ''}`}
              >
                  <div className="flex items-center gap-2 mb-1">
                      <Mountain size={12} style={{ color: shapeColor }} />
                      <span className={`text-[8px] font-bold uppercase ${mode.muted}`}>Kurtosis</span>
                  </div>
                  <span className={`text-xl font-mono font-bold tracking-tighter`} style={{ color: shapeColor }}>
                      {safeKurt.toFixed(3)}
                  </span>
                  <span className="text-[7px] text-slate-500 uppercase font-bold mt-1">Excess: {(safeKurt - 3).toFixed(2)}</span>
              </div>

              {/* SHAPE CARD */}
              <div 
                  onClick={() => setActiveOverlay(activeOverlay === 'SHAPE' ? null : 'SHAPE')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-between cursor-pointer hover:bg-white/5 transition-all ${activeOverlay === 'SHAPE' ? 'ring-1 ring-white/20' : ''}`}
              >
                  <div className="flex items-center gap-2 mb-1">
                      <BarChart3 size={12} className="text-teal-400" />
                      <span className={`text-[8px] font-bold uppercase ${mode.muted}`}>Topology</span>
                  </div>
                  <span className={`text-xs font-bold tracking-wide`} style={{ color: shapeColor }}>
                      {shapeClass.split(' ')[0]}
                  </span>
                  <span className="text-[7px] text-slate-500 uppercase font-bold mt-1">{isLeptokurtic ? "High Risk" : "Stable"}</span>
              </div>

          </div>
      </div>
    </ModuleWrapper>
  );
};
